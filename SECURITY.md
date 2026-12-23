# Seguridad y privacidad / Security and privacy

## Reportar un problema / Report a problem
Usa **Security, Report a vulnerability** en GitHub. No abras un issue público con detalles que permitan explotarlo.
Please use GitHub private vulnerability reporting instead of a public issue.

## Diseño / Design
- Captures, recordings and recognized text stay on your computer. The only connection the program makes is to GitHub, once a day, to ask which version is the latest. It sends nothing about you or your captures, although GitHub sees your IP address as with any visit. Turn it off in *Ajustes*, *Buscar versiones nuevas cada día* (Settings, Look for new versions every day).
- The interface runs sandboxed. It reaches the system through a fixed list of calls and only touches files that you chose or that belong to the library.
- The step guide listens to mouse clicks only while it is running. The keyboard is never recorded.
- To hide data for good, use the solid block and export the image. The library item and the `.zarpa` project keep the original picture and its recognized text so that you can still edit them: **do not send the project file if the data is private**.
- The library is not encrypted. Protect it with your user account and disk encryption.
