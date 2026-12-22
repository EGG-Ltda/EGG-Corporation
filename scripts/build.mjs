import {mkdir,readdir,copyFile} from 'node:fs/promises';
await mkdir('dist',{recursive:true});
for(const file of await readdir('public'))if(/\.(html|css|js|svg|png|ttf|txt)$/.test(file))await copyFile('public/'+file,'dist/'+file);
console.log('EGG: interface pronta em dist/.');
