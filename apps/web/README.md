# Catálogo Corderaguas

Versión local del catálogo comercial. Incluye 44 referencias de ocho marcas, seis industrias, búsqueda y una selección de equipos con cantidades para cotizar.

## Configuración de la API

La web puede leer `PUBLIC_API_URL` durante el build desde el entorno o desde un archivo local `.env`; consulte `.env.example`. El valor es público y debe ser un origen HTTPS sin ruta, por ejemplo `https://<api-domain>`. Déjelo vacío para la vista local del mismo origen. Nunca coloque credenciales en esta variable ni en la web.

El frontend y la API intercambian mensajes entre orígenes permitidos por `ALLOWED_ORIGINS`. La beta HTTPS requiere además el origen autorizado y el código de acceso configurados en la API; definir esta variable por sí sola no habilita la voz. Se requiere completar y verificar los controles de producción antes de activar voz o desplegar.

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

Las fotos se cargan desde el directorio público de imágenes de Corderaguas y requieren internet. Cada tarjeta muestra el modelo si no hay una foto disponible. Las cotizaciones quedan en el navegador. Podés copiar el texto y pegarlo en el formulario oficial. El campo `company.whatsapp` permite habilitar WhatsApp con el número comercial confirmado en formato internacional.

Esta versión está configurada para ejecución local. Incluye las páginas por industria y por producto, y solicita que los buscadores no indexen el borrador.
