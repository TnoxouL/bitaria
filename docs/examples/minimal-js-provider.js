globalThis.bitariaProvider = {
  handshake() {
    return {
      provider_id: "example_js",
      display_name: "Example JS Provider",
      protocol_version: 1,
      capabilities: ["search"]
    };
  },
  search(req) {
    const resp = JSON.parse(host.httpRequest(JSON.stringify({
      url: "https://api.example.com/search?q=" + encodeURIComponent(req.keywords),
      method: "GET"
    })));
    if (resp.error) throw new Error(resp.error);
    const data = JSON.parse(resp.body);
    return {
      tracks: (data.items || []).map((item) => ({
        id: String(item.id),
        provider_id: "example_js",
        title: item.title,
        artists: item.artists || [],
        artist_ids: [],
        album: item.album || "",
        album_id: null,
        cover_url: item.cover || null,
        duration_ms: item.duration_ms || null,
        is_cloud: false,
        is_podcast: false
      })),
      playlists: [],
      total: (data.items || []).length,
      has_more: false
    };
  },
  resolveStream(req) {
    return {
      url: "https://cdn.example.com/audio/" + req.track_id + ".flac",
      headers: [],
      container_hint: "flac",
      declared_bitrate_bps: 1411000,
      size_bytes: null,
      expires_at_unix_ms: null,
      origin_tag: { kind: "official_original" }
    };
  }
};
