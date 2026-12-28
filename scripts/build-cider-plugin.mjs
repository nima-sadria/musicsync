import {build} from 'esbuild'
import {mkdir,readFile,writeFile} from 'node:fs/promises'
import {zipSync} from 'fflate'
const id = 'ir.headbangers.musicsync'
const dir = 'dist-cider/'+id
const bundle = await build({entryPoints:['plugins/cider/main.js'],bundle:true,format:'esm',platform:'browser',write:false,metafile:true})
if (Object.keys(bundle.metafile.inputs).some(p=>!['plugins/cider/controls.js','plugins/cider/transfer.js','plugins/cider/library.js','plugins/cider/main.js'].includes(p.replaceAll('\\','/'))))
  throw Error('Unexpected module in preview build')
const files = {'plugin.js':bundle.outputFiles[0].contents,'plugin.yml':await readFile('plugins/cider/plugin.yml')}
await mkdir(dir,{recursive:true})
for (const [file,data] of Object.entries(files)) await writeFile(dir+'/'+file,data)
await writeFile('dist-cider/MusicSync-Cider-preview.zip',zipSync({[id]:files}))
