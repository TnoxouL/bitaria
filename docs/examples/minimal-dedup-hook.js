globalThis.bitariaHookPlugin = {
  id: "example.dedup_quality",
  priority: 10,
  onSearchResults(_ctx, items) {
    const groups = new Map();
    const order = [];
    for (const item of items) {
      const key = `${item.primary.title.toLowerCase()}::${(item.primary.artists[0] || "").toLowerCase()}`;
      if (!groups.has(key)) {
        groups.set(key, []);
        order.push(key);
      }
      groups.get(key).push(item.primary);
    }
    return order.map((key) => {
      const list = groups.get(key);
      const localIdx = list.findIndex((t) => t.provider_id === "local");
      const primary = localIdx >= 0 ? list.splice(localIdx, 1)[0] : list.shift();
      return { primary, alternates: list, badges: list.length > 0 ? [`${list.length + 1}源`] : [] };
    });
  }
};
