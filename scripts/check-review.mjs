// Create or reuse the initial review. No playlist mutations.
import {LibraryStore} from './server/store.ts'
import {research} from './server/research.ts'
import {tools} from './server/gateway.ts'
import {CiderBridge} from './server/cider.ts'
import {Client} from '@modelcontextprotocol/sdk/client/index.js'
import {InMemoryTransport} from '@modelcontextprotocol/sdk/inMemory.js'
import assert from 'node:assert/strict'
const store=new LibraryStore('/data')
const rev=store.rev()
const service=research(store)
const existing=service.history().find(h=>!h.quick&&h.prompt==='Rock & Metal · 57')
const review=existing?service.read(existing.id):service.start({prompt:'Rock & Metal · 57',quick:false})
assert.equal(review.tasks.length,57)
const server=tools(()=>store,undefined,new CiderBridge(store.db))
const [clientTransport,serverTransport]=InMemoryTransport.createLinkedPair()
const client=new Client({name:'MusicSync preview test',version:'1'})
await server.connect(serverTransport)
await client.connect(clientTransport)
const res=await client.callTool({name:'read_review',arguments:{id:review.id}})
assert.ok(!res.isError)
assert.equal(JSON.parse(res.content[0].text).id,review.id)
assert.equal(store.rev(),rev)
console.log({review:review.id,rev,tracks:review.tasks.length,withPrevious:review.tasks.filter(t=>t.previous).length,agents:store.db.prepare("SELECT count(*) AS n FROM cider_agents WHERE revoked=0").get().n})
await client.close()
await server.close()
store.db.close()
