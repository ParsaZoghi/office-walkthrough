# One apartment, six offices

Pick one of six office designs and walk through it in first person, in the browser. A static site: no build step, and nothing is loaded from other servers.

To run it locally, serve this folder (opening `index.html` directly does not work) and go to http://localhost:8123:

```
python -m http.server 8123
```

Built with [three.js](https://threejs.org) (MIT) and the typeface Archivo (SIL Open Font License); their licences are in `vendor/`. The models and their light were made in Blender.
