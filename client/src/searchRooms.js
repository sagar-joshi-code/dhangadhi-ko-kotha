export function normalizeAmenities(amenities) {
  if (Array.isArray(amenities)) return amenities.map((a) => String(a ?? '').trim()).filter(Boolean);
  if (typeof amenities === 'string') {
    const trimmed = amenities.trim();
    if (!trimmed) return [];
    if (trimmed.startsWith('[')) {
      try {
        const parsed = JSON.parse(trimmed);
        if (Array.isArray(parsed)) return parsed.map((a) => String(a ?? '').trim()).filter(Boolean);
      } catch {
        // fall through to comma-separated parsing
      }
    }
    return trimmed.split(',').map((s) => s.trim()).filter(Boolean);
  }
  return [];
}

export function matchesRoomSearch(room, query) {
  const q = String(query || '').trim().toLowerCase();
  if (!q) return true;
  const title = String(room?.title || '').toLowerCase();
  const tole = String(room?.tole_area || '').toLowerCase();
  const description = String(room?.description || '').toLowerCase();
  const amenities = normalizeAmenities(room?.amenities).map((a) => a.toLowerCase());
  return (
    title.includes(q) ||
    tole.includes(q) ||
    description.includes(q) ||
    amenities.some((a) => a.includes(q))
  );
}
