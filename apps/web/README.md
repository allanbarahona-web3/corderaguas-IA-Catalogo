# Catálogo Corderaguas

Versión local del catálogo comercial. Incluye 44 referencias de ocho marcas, seis industrias, búsqueda y una selección de equipos con cantidades para cotizar.

## Configuración de la API

La web puede leer `PUBLIC_API_URL` durante el build desde el entorno o desde un archivo local `.env`; consulte `.env.example`. El valor es público y debe ser un origen HTTPS sin ruta, por ejemplo `https://<api-domain>`. Para el servidor local independiente use `http://127.0.0.1:3000` y permita `http://127.0.0.1:4173` en `ALLOWED_ORIGINS` de la API. Déjelo vacío solo si el catálogo y la API comparten origen. Nunca coloque credenciales en esta variable ni en la web.

El frontend y la API intercambian mensajes entre orígenes permitidos por `ALLOWED_ORIGINS`. La beta HTTPS requiere además el origen autorizado y el código de acceso configurados en la API; definir esta variable por sí sola no habilita la voz. Se requiere completar y verificar los controles de producción antes de activar voz o desplegar.

`CATALOG_VOICE_PREVIEW=true` incluye los controles de voz al compilar; con `false` o sin definirlos, no se incluyen. Al cargarse una página que los incluye, el navegador consulta la disponibilidad de la API: los botones solo se muestran cuando `VOICE_ENABLED=true` y la API tiene la configuración necesaria. Si la API no responde, permanecen ocultos. Cambiar la variable del frontend requiere recompilar y publicar una versión aprobada; la variable de la API requiere reiniciar su servicio.

## Abrir en Linux

Descomprimí el ZIP, entrá a la carpeta `corderaguas-catalogo` y ejecutá:

```bash
pnpm start
```

Abrí [http://127.0.0.1:4173/](http://127.0.0.1:4173/) en el navegador. Requiere Node.js 22.13 o superior y pnpm 11.5.2; el catálogo no tiene dependencias externas. Podés detener el servidor con Ctrl+C. Si querés usar otro puerto, ejecutá `CORDERAGUAS_PORT=4180 pnpm start`.

Con Python 3 también podés abrir la versión incluida en el ZIP sin reconstruirla:

```bash
python3 -m http.server 4173 --bind 127.0.0.1 --directory dist
```

## Editar el catálogo

- `src/catalogo.json` contiene productos, usos, sectores, fotos y enlaces públicos.
- `build.mjs` genera las páginas estáticas en `dist/`, sin copiar los PDFs fuente. Las fichas se entregan a través de la ruta de la API documentada en el README raíz.
- `src/assets/` contiene los estilos y el comportamiento interactivo.
- `pnpm run build` reconstruye las páginas. Cada producto se define una vez y aparece en los sectores que lista su ficha.

Las fotos se cargan desde el directorio público de imágenes de Corderaguas y requieren internet. Cada tarjeta muestra el modelo si no hay una foto disponible. La selección de productos queda en el navegador hasta que se envía la solicitud; la API entrega la solicitud por correo y no guarda los datos del cliente. El campo `company.whatsapp` permite habilitar WhatsApp con el número comercial confirmado en formato internacional.

## Indexación y descubrimiento

El build es indexable por defecto para el dominio canónico `https://catalogo.costarica.lambtech.us`. Las vistas previas y de desarrollo de Vercel mantienen `noindex, nofollow` y bloquean los rastreadores. En otros entornos de prueba, configurar `CATALOG_INDEXABLE=false` durante la compilación; `CATALOG_INDEXABLE=true` permite habilitar explícitamente la indexación. El servidor local conserva su cabecera `X-Robots-Tag: noindex, nofollow`, aun con un build indexable. El catálogo es un proyecto independiente; el subdominio de Lambtech es su dirección pública actual.

El build genera URLs canónicas, metadatos, datos estructurados de producto y `sitemap.xml` con la portada, el catálogo, las industrias y los productos. Las páginas de compartir apuntan a la portada como canónica y no se incluyen en el sitemap. `robots.txt` permite el rastreo general y OAI-SearchBot en el build indexable; las fichas técnicas quedan fuera del rastreo y del sitemap. La regla general también permite otros rastreadores, incluido GPTBot: cambiarla requiere una decisión sobre uso para entrenamiento, independiente de la búsqueda.

Después del despliegue aprobado, comprobar en el dominio público `robots.txt`, `sitemap.xml`, las cabeceras y varias páginas de producto; verificar la propiedad del subdominio en Google Search Console y enviar `https://catalogo.costarica.lambtech.us/sitemap.xml`. La configuración no garantiza inclusión ni posiciones. Antes de publicar, confirmar los derechos de uso del contenido y de las fichas técnicas; estas últimas siguen sirviéndose mediante la API y no forman parte del build.
