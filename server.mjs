import http from 'node:http';
import {handler} from './app.mjs';
http.createServer(handler).listen(Number(process.env.PORT||3000),process.env.HOST||'127.0.0.1',()=>console.log(`egg em http://localhost:${process.env.PORT||3000}`));
