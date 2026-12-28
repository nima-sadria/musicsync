import test from 'node:test'
import assert from 'node:assert/strict'
import plugin from '../plugins/cider/main.js'

test('Cider pairing switches views, restores the saved server and disconnects',async t=>{
  const storage=new Map()
  const fields=new Map()
  const dialog={addEventListener(){}}
  const host={
    attachShadow:()=>({
      set innerHTML(html){
        for(const [,id] of html.matchAll(/id="([^"]+)"/g))
          fields.set(id,{replaceChildren(){},value:'',open:id==='settings'})
      },
      getElementById:id=>fields.get(id),
      querySelector:()=>dialog
    }),
    addEventListener(type,listener){this[type]=listener}
  }
  const mocks={
    window:{},document:{getElementById:()=>null,createElement:()=>host,body:{append(){}}},
    localStorage:{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)},
    fetch:async url=>({ok:true,json:async()=>url.endsWith('/pair')?{token:'test'}:null})
  }
  for(const [key,value] of Object.entries(mocks)){
    const old=globalThis[key]
    globalThis[key]=value
    t.after(()=>{if(old===undefined)delete globalThis[key];else globalThis[key]=old})
  }
  t.after(()=>host.shutdown?.())
  const field=id=>fields.get(id)
  plugin.setup()
  field('origin').value='https://example.org'
  field('pairCode').value='test'
  await field('connect').onsubmit({preventDefault(){}})
  await new Promise(resolve=>setImmediate(resolve))
  assert.equal(field('login').hidden,true)
  assert.equal(field('pairCode').value,'')
  assert.equal(field('stop').hidden,false)
  assert.equal(field('connection').textContent,'Connected')
  host.shutdown()
  plugin.setup()
  assert.equal(field('origin').value,'https://example.org')
  assert.equal(field('settings').open,false)
  assert.equal(field('login').hidden,true)
  field('stop').onclick()
  assert.equal(storage.size,0)
  assert.equal(field('login').hidden,false)
  assert.equal(field('settings').open,true)
  assert.equal(field('pairCode').disabled,false)
})
