// Test-only integration. Deliberately excluded from the installed preview bundle.
import { preview } from './library.js'

export async function applyCopy(reader, store, plan, approved) {
  if (!approved || approved !== JSON.stringify(plan)) throw Error('Approval required for this exact preview')
  const lists = await reader.playlists()
  const source = lists.find(p => p.id === plan.from)
  const destination = lists.find(p => p.id === plan.to)
  if (!source || !destination?.canEdit) throw Error('Playlist unavailable or read-only')
  const song = (await reader.tracks(source.id)).find(t => t.id === plan.song.id && t.type === plan.song.type)
  if (!song) throw Error('Source song changed')
  const current = preview(source, song, destination, await reader.tracks(destination.id))
  if (JSON.stringify(current) !== approved) throw Error('Destination changed. Preview again.')
  if (typeof store?.addToPlaylist !== 'function') throw Error('Cider editor unavailable')
  try {
    await store.addToPlaylist(current.to, [current.song])
    const actual = (await reader.tracks(current.to)).map(t => [t.type, t.id])
    if (JSON.stringify(actual) === JSON.stringify([...current.before,[song.type,song.id]]))
      return {status:'verified'}
  } catch { /* A lost reply does not imply a failed write. */ }
  return {status:'unknown',retry:false}
}

// Adapter contract for the isolated round-trip test. Never remove by song ID:
// that could remove multiple occurrences or overwrite a subsequent edit.
export async function undoCopy(reader, removeAt, receipt) {
  if (receipt?.status !== 'verified' || !receipt.plan || !receipt.approved ||
      receipt.approved !== JSON.stringify(receipt.plan)) throw Error('Verified receipt required')
  const {to,from,song,before} = receipt.plan
  const lists = await reader.playlists()
  if (from === to || !lists.find(p => p.id === to)?.canEdit) throw Error('Read-only')
  const ordered = async () => (await reader.tracks(to)).map(t => [t.type,t.id])
  const expected = [...before,[song.type,song.id]]
  if (JSON.stringify(await ordered()) !== JSON.stringify(expected)) throw Error('Destination changed')
  try {
    await removeAt(to,before.length,expected)
    if (JSON.stringify(await ordered()) === JSON.stringify(before)) return {status:'undone'}
  } catch {}
  return {status:'unknown',retry:false}
}
