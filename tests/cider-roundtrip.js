// Device-bound developer test only. Never included in release builds.
// Pin both the local target and the source in a private QA build. No generic write endpoint.
import {applyCopy} from '../plugins/cider/edit.js'
import {preview} from '../plugins/cider/library.js'

export async function testCopy(reader, store, target, save) {
  const lists=await reader.playlists()
  const matches=lists.filter(p=>p.name===target.name)
  const dest=matches[0], source=lists.find(p=>p.id===target.source)
  if(!/^MusicSync QA [A-F0-9]{6}$/.test(target.name)||matches.length!==1||
     dest?.id!==target.id||!dest?.canEdit||!source?.canEdit||source.id===dest.id)throw Error('Invalid QA playlist')
  const song=(await reader.tracks(source.id)).find(t=>t.id===target.track&&t.type==='library-songs'&&String(t.catalog)===target.catalog)
  if(!song)throw Error('Missing library recording')
  const plan=preview(source,song,dest,await reader.tracks(dest.id))
  if(plan.before.length)throw Error('Test requires an empty playlist')
  await save(plan)
  const guarded={addToPlaylist:async(id,items)=>{
    const current=(await reader.playlists()).find(p=>p.id===target.id)
    if(id!==target.id||!current?.canEdit||current.name!==target.name||(await reader.tracks(id)).length)
      throw Error('Stale target')
    await store.addToPlaylist(id,items)
  }}
  const receipt=await applyCopy(reader,guarded,plan,JSON.stringify(plan))
  return {receipt,plan,track:song.name,artist:song.artist}
}

// Undo the creation of a disposable test fixture, never an existing playlist.
// This does not establish support for undoing individual playlist memberships.
export async function undoFixture(reader,store,target,plan,save){
  if(!/^MusicSync QA [A-F0-9]{6}$/.test(target.name)||plan?.from!==target.source||plan?.to!==target.id||
      plan.from===plan.to||plan.before?.length!==0||plan.position!==1||plan.song?.id!==target.track||
      plan.song.type!=='library-songs'||typeof store?.deletePlaylist!=='function')throw Error('Invalid receipt')
  const check=async()=>{
    const lists=await reader.playlists()
    const matches=lists.filter(p=>p.name===target.name)
    if(matches.length!==1||matches[0].id!==target.id||!matches[0].canEdit)throw Error('Test playlist changed')
    if(!(await reader.tracks(target.source)).some(t=>t.id===target.track&&String(t.catalog)===target.catalog))throw Error('Source changed')
    const tracks=await reader.tracks(target.id)
    if(tracks.length!==1||tracks[0].type!=='library-songs'||tracks[0].id!==target.track||String(tracks[0].catalog)!==target.catalog)throw Error('Test contents changed')
    return {playlist:matches[0],tracks}
  }
  await save(await check())
  await check()
  try{await store.deletePlaylist(target.id)}catch{return {status:'unknown',retry:false}}
  return {status:(await reader.playlists()).some(p=>p.id===target.id)?'unknown':'undone',retry:false}
}
