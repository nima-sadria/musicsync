const playlistsPath = '/v1/me/library/playlists'
const idPattern = /^[a-zA-Z0-9._:-]{1,200}$/
function checkId(value) {
  if (typeof value !== 'string' || !idPattern.test(value) || value === '.' || value === '..')
    throw Error('Invalid library ID')
  return value
}

// Follow only numeric offsets for the original relationship. Never follow an arbitrary URL.
export async function readPages(read, path) {
  const rows = []
  let total
  for (let page = 0; page < 1000; page++) {
    const result = await read(path, { limit: 100, offset: rows.length })
    const body = Array.isArray(result?.data) ? result : result?.data
    if (!Array.isArray(body?.data) || body.errors?.length || result?.errors?.length)
      throw Error('Cider did not return a complete page. Check Apple Music sign-in.')
    if (body.meta?.total != null) {
      total ??= body.meta.total
      if (!Number.isSafeInteger(total) || total !== body.meta.total)
        throw Error('Library changed during reading. Refresh.')
    }
    rows.push(...body.data)
    if (total !== undefined && rows.length > total) throw Error('Inconsistent library count')
    if (!body.next && (total == null || total === rows.length)) return rows
    if (!body.data.length) throw Error('Incomplete library page')
    if (body.next) {
      const next = new URL(body.next, 'https://api.music.apple.com' + path)
      if (next.pathname !== path || next.searchParams.get('offset') !== String(rows.length))
        throw Error('Unexpected pagination. Refresh.')
    }
  }
  throw Error('Too many library pages')
}

export function ciderReader(host) {
  const read = (path, params) => {
    if (typeof host.CiderApp?.v3 === 'function') return host.CiderApp.v3(path, params)
    const mk = host.MusicKit?.getInstance?.()
    if (typeof mk?.api?.music !== 'function') throw Error('Cider library API unavailable')
    return mk.api.music(path, params)
  }
  return {
    async snapshot() {
      const playlists = [], songs = new Map()
      for (const p of await this.playlists()) {
        if (!p.canEdit) continue
        const tracks = await this.tracks(p.id)
        if (p.count != null && tracks.length !== p.count) throw Error('Playlist changed')
        playlists.push({...p, tracks})
        for (const t of tracks) if(t.type === 'library-songs') songs.set(t.id,t)
      }
      return {capturedAt:new Date().toISOString(),scope:'editable playlists', playlists,songs:[...songs.values()]}
    },
    async playlists() {
      const data = await readPages(read, playlistsPath)
      const ids = new Set()
      return data.map(p => {
        const id = checkId(p.id)
        if (ids.has(id)) throw Error('Duplicate playlist ID. Refresh.')
        ids.add(id)
        const a = p.attributes || {}
        return { id, name: a.name || id, canEdit: a.canEdit === true && a.isSmart !== true,
          count: a.trackCount ?? p.relationships?.tracks?.meta?.total }
      })
    },
    async tracks(id) {
      const data = await readPages(read, playlistsPath + '/' + checkId(id) + '/tracks')
      return data.map(t => ({
        id: checkId(t.id), type: t.type, name: t.attributes?.name || t.id,
        artist: t.attributes?.artistName || '', album: t.attributes?.albumName || '',
        catalog: t.attributes?.playParams?.catalogId || t.relationships?.catalog?.data?.[0]?.id
      }))
    }
  }
}

export function preview(source, song, destination, list) {
  if (!source || !destination || source.id === destination.id) throw Error('Choose a different playlist')
  if (!destination.canEdit) throw Error('This playlist is read-only')
  checkId(source.id)
  checkId(destination.id)
  checkId(song.id)
  if (song.type !== 'library-songs') throw Error('Select an existing library song')
  if (list.some(t => t.id === song.id || (song.catalog && t.catalog === song.catalog)))
    throw Error('This recording is already in the destination')
  return {
    from: source.id, to: destination.id, song: {id: song.id, type: song.type},
    before: list.map(t => [t.type, t.id]), position: list.length + 1
  }
}
