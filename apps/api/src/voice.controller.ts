import { Body, Controller, Delete, Get, Headers, Param, Post, Req, Res } from '@nestjs/common';
import { VoiceService } from './voice.service';

@Controller('voice')
export class VoiceController {
  constructor(private readonly voice: VoiceService) {}
  private authorized(req: any, token?: string): boolean {
    const host = req.headers.host;
    return /^127\.0\.0\.1:\d+$/.test(host || '') && req.headers.origin === `http://${host}` && token === this.voice.token;
  }
  @Get()
  page(@Req() req: any, @Res() res: any): void {
    if (!/^127\.0\.0\.1:\d+$/.test(req.headers.host || '') || (req.headers.origin && req.headers.origin !== `http://${req.headers.host}`) || !this.voice.enabled()) { res.status(404).send('No disponible'); return; }
    res.set('Cache-Control', 'no-store').set('Content-Security-Policy', "default-src 'self'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; media-src 'self' blob:");
    res.type('html').send(page(this.voice.token));
  }
  @Post('session')
  async start(@Req() req: any, @Res() res: any, @Headers('x-local-token') token: string, @Body() body: unknown): Promise<void> {
    if (!this.authorized(req, token)) { res.status(403).json({ error: 'forbidden' }); return; }
    if (!body || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).some((key) => !['sdp', 'contextProductId'].includes(key)) || typeof (body as any).sdp !== 'string') { res.status(400).json({ error: 'invalid' }); return; }
    const context = (body as any).contextProductId;
    if (context !== undefined && (typeof context !== 'string' || !/^[a-z0-9-]{1,130}$/.test(context))) { res.status(400).json({ error: 'invalid' }); return; }
    let disconnected = false; res.once('close', () => { if (!res.writableFinished) disconnected = true; });
    try {
      const result = await this.voice.start((body as any).sdp, (body as any).contextProductId);
      if (disconnected) { await this.voice.stop(result.id); return; }
      res.set('Cache-Control', 'no-store').json(result);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'unavailable';
      if (!disconnected) res.status(message === 'limit' ? 429 : message === 'invalid' ? 400 : 503).json({ error: message === 'limit' ? 'limit' : 'unavailable' });
    }
  }
  @Get('session/:id')
  status(@Req() req: any, @Res() res: any, @Headers('x-local-token') token: string, @Param('id') id: string): void {
    // GET requests from the same origin do not always carry Origin; require the
    // unpredictable page token and the exact loopback Host instead.
    if (!/^127\.0\.0\.1:\d+$/.test(req.headers.host || '') || token !== this.voice.token) { res.status(403).end(); return; }
    const status = this.voice.status(id); res.set('Cache-Control', 'no-store').status(status ? 200 : 404).json(status || { state: 'ended' });
  }
  @Delete('session/:id')
  async stop(@Req() req: any, @Res() res: any, @Headers('x-local-token') token: string, @Param('id') id: string): Promise<void> {
    if (!this.authorized(req, token)) { res.status(403).end(); return; }
    await this.voice.stop(id); res.status(204).end();
  }
}

function page(token: string): string {
  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Prueba de voz Corderaguas</title><style>body{font:16px system-ui;max-width:38rem;margin:4rem auto;padding:0 1rem;color:#17354a}button{padding:.7rem 1rem;margin:.3rem;border-radius:.4rem;cursor:pointer}#status{padding:1rem;background:#eef5f7;border-radius:.5rem}</style></head><body><h1>Prueba de voz</h1><p>Consulta el catálogo de Corderaguas.</p><button id="start">Empezar a hablar</button><button id="mute" disabled>Silenciar</button><button id="end" disabled>Terminar</button><p id="status" role="status">Sin conexión</p><p id="citation"></p><audio id="audio" autoplay></audio><script>
const token=${JSON.stringify(token)}, start=document.querySelector('#start'), mute=document.querySelector('#mute'), end=document.querySelector('#end'), status=document.querySelector('#status'), citation=document.querySelector('#citation'), audio=document.querySelector('#audio');
let pc, stream, session, channel, poll, request, disconnectTimer, generation=0, speaking=false, userMuted=false;
const headers={'x-local-token':token};
function updateListeningStatus(){const track=stream?.getAudioTracks()[0];if(speaking)status.textContent='Respondiendo…';else if(userMuted)status.textContent='Micrófono silenciado';else if(session&&pc?.connectionState==='connected'&&channel?.readyState==='open'&&track?.readyState==='live'&&track.enabled)status.textContent='Te escucho';else status.textContent='Conectando…'}
function syncMic(){if(stream)stream.getAudioTracks().forEach(t=>{t.enabled=!userMuted&&!speaking});updateListeningStatus()}
async function cleanup(label='Sin conexión') { generation++; if(request) request.abort(); request=null; clearInterval(poll); poll=null; clearTimeout(disconnectTimer); const id=session; session=null; if(stream) stream.getTracks().forEach(t=>t.stop()); stream=null; speaking=false; userMuted=false; if(pc) { pc.onconnectionstatechange=null; pc.close(); } pc=null; channel=null; audio.srcObject=null; start.disabled=false; mute.disabled=true; mute.textContent='Silenciar'; end.disabled=true; status.textContent=label; if(id) fetch('/voice/session/'+encodeURIComponent(id),{method:'DELETE',headers,keepalive:true}).catch(()=>{}); }
function endLabel(reason){return reason==='duration_limit'?'Sesión terminada: se alcanzó el límite de 120 segundos.':reason==='sideband_error'?'Sesión terminada: error en la conexión de control.':reason==='sideband_closed'?'Sesión terminada: se cerró la conexión de control.':'Conexión finalizada';}
async function connectionEnded(){let label='Conexión finalizada';if(session){try{const r=await fetch('/voice/session/'+encodeURIComponent(session),{headers});if(r.ok){const s=await r.json();if(s.state==='ended')label=endLabel(s.reason)}}catch{}}cleanup(label)}
async function startVoice(providedStream,contextProductId){const run=++generation;start.disabled=true;end.disabled=false;status.textContent='Solicitando micrófono…';citation.textContent='';try{const acquired=providedStream||await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true}});if(run!==generation){acquired.getTracks().forEach(t=>t.stop());return}stream=acquired;stream.getAudioTracks().forEach(t=>{t.onended=()=>{if(stream===acquired)cleanup('Micrófono desconectado')}});pc=new RTCPeerConnection();pc.ontrack=e=>{audio.srcObject=e.streams[0];audio.play().catch(()=>{status.textContent='No se pudo reproducir el audio; revise los permisos del navegador.'})};pc.onconnectionstatechange=()=>{if(!pc)return;clearTimeout(disconnectTimer);if(pc.connectionState==='disconnected'){updateListeningStatus();disconnectTimer=setTimeout(()=>{if(pc?.connectionState==='disconnected')connectionEnded()},5000)}else if(['failed','closed'].includes(pc.connectionState))connectionEnded();else if(pc.connectionState==='connected')updateListeningStatus()};stream.getTracks().forEach(t=>pc.addTrack(t,stream));channel=pc.createDataChannel('oai-events');channel.onopen=()=>updateListeningStatus();channel.onclose=()=>{if(session&&pc)updateListeningStatus()};channel.onmessage=e=>{try{const event=JSON.parse(e.data);if(event.type==='output_audio_buffer.started'){speaking=true;syncMic();status.textContent='Respondiendo…'}else if(event.type==='output_audio_buffer.stopped'||event.type==='output_audio_buffer.cleared'){speaking=false;syncMic()}else if(event.type==='response.done'&&event.response?.status==='incomplete'&&event.response?.status_details?.reason==='max_output_tokens')status.textContent='La respuesta alcanzó el límite de salida; intentá preguntar de nuevo.'}catch{}};const offer=await pc.createOffer();await pc.setLocalDescription(offer);if(run!==generation)return;status.textContent='Conectando…';request=new AbortController();const response=await fetch('/voice/session',{method:'POST',headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify({sdp:pc.localDescription.sdp,...(contextProductId?{contextProductId}:{})}),signal:request.signal});if(!response.ok)throw Error('session');const data=await response.json();if(run!==generation){fetch('/voice/session/'+encodeURIComponent(data.id),{method:'DELETE',headers,keepalive:true});return}session=data.id;await pc.setRemoteDescription({type:'answer',sdp:data.sdp});if(run!==generation)return;mute.disabled=false;updateListeningStatus();poll=setInterval(async()=>{try{const r=await fetch('/voice/session/'+encodeURIComponent(session),{headers});if(!r.ok){cleanup('Sesión terminada');return}const s=await r.json();if(window.parent!==window)window.parent.postMessage({type:"corderaguas-voice-proposal",proposal:s.quoteProposal||null,resultProductIds:s.resultProductIds||[]},location.origin);if(s.state==='ended'){cleanup(endLabel(s.reason));return}citation.textContent=s.citation?'Ficha: página '+s.citation.page+' · enlace público no confirmado':''}catch{cleanup('Conexión interrumpida')}},1000)}catch(e){if(run===generation)cleanup('No se pudo iniciar. Revise el micrófono y la configuración.')}}
start.onclick=()=>startVoice();window.startVoiceFromCatalog=(providedStream,contextProductId)=>startVoice(providedStream,contextProductId);
mute.onclick=()=>{if(!stream)return;userMuted=!userMuted;syncMic();mute.textContent=userMuted?'Activar micrófono':'Silenciar';};end.onclick=()=>cleanup();window.addEventListener('pagehide',()=>cleanup());
</script></body></html>`;
}
