/* Coordinate proximity search for the game tracker.
 * Used by games/Universal.js in the browser and by scripts/coord-search.test.js in Node.
 *
 * Items keep their existing ids. Search reads numeric lat/long when present and
 * otherwise parses a geographic pair out of location/guide text.
 */
(function (root, factory) {
    const api = factory();
    if (typeof module === 'object' && module.exports) module.exports = api;
    else root.WWCoordSearch = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';

    const RADIUS_KM = 15;
    const CODE_RE = /^[a-z]{2}[\s-]*[a-z]{3}[\s-]*\d{1,3}$/i;

    function isGeo(lat, lng) {
        return Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180;
    }

    function normText(s) {
        return String(s || '').replace(/[−–—]/g, '-');
    }

    function parsePairFromText(text) {
        const s = normText(text);
        if (!s) return null;
        const labeled = s.match(/lat(?:itude)?\s*[:=]?\s*(-?\d+(?:\.\d+)?)\s*[,;/]?\s*(?:long(?:itude)?|lng|lon)\s*[:=]?\s*(-?\d+(?:\.\d+)?)/i);
        if (labeled) {
            const lat = Number(labeled[1]), lng = Number(labeled[2]);
            if (isGeo(lat, lng)) return { lat, long: lng };
        }
        const labeledRev = s.match(/(?:long(?:itude)?|lng|lon)\s*[:=]?\s*(-?\d+(?:\.\d+)?)\s*[,;/]?\s*lat(?:itude)?\s*[:=]?\s*(-?\d+(?:\.\d+)?)/i);
        if (labeledRev) {
            const lng = Number(labeledRev[1]), lat = Number(labeledRev[2]);
            if (isGeo(lat, lng)) return { lat, long: lng };
        }
        const m = s.match(/(-?\d+\.\d+)\s*[,;/ ]\s*(-?\d+\.\d+)/);
        if (!m) return null;
        const a = Number(m[1]), b = Number(m[2]);
        if (!isGeo(a, b)) return null;
        // Geographic lat/long: first value is latitude unless it cannot be one.
        if (Math.abs(a) > 90 && Math.abs(b) <= 90) return { lat: b, long: a };
        return { lat: a, long: b };
    }

    function itemCoords(it) {
        if (!it || typeof it !== 'object') return null;
        if (it.lat != null && (it.long != null || it.lng != null)) {
            const lat = Number(it.lat), lng = Number(it.long != null ? it.long : it.lng);
            if (isGeo(lat, lng)) return { lat, long: lng };
        }
        return parsePairFromText([it.location, it.guide, it.sub, it.body].filter(Boolean).join(' '));
    }

    function boundsOf(items) {
        let minLat = 90, maxLat = -90, minLong = 180, maxLong = -180, n = 0;
        (items || []).forEach((it) => {
            const c = itemCoords(it);
            if (!c) return;
            n++;
            if (c.lat < minLat) minLat = c.lat;
            if (c.lat > maxLat) maxLat = c.lat;
            if (c.long < minLong) minLong = c.long;
            if (c.long > maxLong) maxLong = c.long;
        });
        return n ? { minLat, maxLat, minLong, maxLong, n } : null;
    }

    function inRange(v, min, max, pad) {
        return v >= min - pad && v <= max + pad;
    }

    function parseSearchQuery(raw, bounds) {
        const s = normText(raw).trim();
        if (!s) return null;
        const compact = s.replace(/\s+/g, '');
        if (CODE_RE.test(compact) || CODE_RE.test(s.replace(/[\s-]+/g, ''))) return null;

        const leftover = s
            .replace(/lat(?:itude)?|long(?:itude)?|\blng\b|\blon\b/gi, ' ')
            .replace(/[-+]?\d+(?:\.\d+)?/g, ' ')
            .replace(/[,;:/\s]+/g, '');
        if (leftover) return null;

        const nums = [];
        const re = /[-+]?\d+(?:\.\d+)?/g;
        let m;
        while ((m = re.exec(s))) nums.push(Number(m[0]));
        if (nums.length !== 2) return null;

        let lat = nums[0], lng = nums[1];
        const longFirst = /(?:long(?:itude)?|\blng\b|\blon\b).{0,16}lat(?:itude)?/i.test(s)
            && !/lat(?:itude)?.{0,16}(?:long(?:itude)?|\blng\b|\blon\b)/i.test(s);
        if (longFirst) {
            lat = nums[1];
            lng = nums[0];
        } else if (Math.abs(nums[0]) > 90 && Math.abs(nums[1]) <= 90) {
            lat = nums[1];
            lng = nums[0];
        } else if (bounds) {
            const pad = 2;
            const aLat = inRange(nums[0], bounds.minLat, bounds.maxLat, pad);
            const bLat = inRange(nums[1], bounds.minLat, bounds.maxLat, pad);
            const aLng = inRange(nums[0], bounds.minLong, bounds.maxLong, pad);
            const bLng = inRange(nums[1], bounds.minLong, bounds.maxLong, pad);
            if (!aLat && bLat && aLng && !bLng) {
                lat = nums[1];
                lng = nums[0];
            }
        }
        if (!isGeo(lat, lng)) return null;
        return { lat, long: lng };
    }

    function haversineKm(a, b) {
        const toRad = (d) => d * Math.PI / 180;
        const dLat = toRad(b.lat - a.lat);
        const dLng = toRad(b.long - a.long);
        const s = Math.sin(dLat / 2) ** 2
            + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
        return 6371 * 2 * Math.atan2(Math.sqrt(s), Math.sqrt(1 - s));
    }

    function formatKm(km) {
        if (!Number.isFinite(km)) return '';
        if (km < 1) return `${Math.round(km * 1000)} m`;
        return `${km < 10 ? km.toFixed(1) : Math.round(km)} km`;
    }

    function rankNearby(query, items, opts) {
        const radiusKm = opts && opts.radiusKm != null ? opts.radiusKm : RADIUS_KM;
        const ranked = [];
        (items || []).forEach((it) => {
            const c = itemCoords(it);
            if (!c) return;
            const km = haversineKm(query, c);
            if (km <= radiusKm) ranked.push({ item: it, km, lat: c.lat, long: c.long });
        });
        ranked.sort((a, b) => a.km - b.km || String(a.item.code || a.item.id || '').localeCompare(String(b.item.code || b.item.id || '')));
        return ranked;
    }

    // Wildlands / Bolivia: lat -13..-21, long -59..-67, always two integer digits.
    const COORD_CHARS_RE = /^[0-9\s,;./+\-−–—]*$/;

    function onlyDigits(s) {
        return String(s || '').replace(/\D/g, '');
    }

    function boliviaHeads() {
        const heads = [];
        for (let i = 13; i <= 21; i++) heads.push(String(i));
        for (let i = 59; i <= 67; i++) heads.push(String(i));
        return heads;
    }

    function isBoliviaCoordPrefix(digits) {
        const d = String(digits || '');
        if (!d) return false;
        const heads = boliviaHeads();
        if (d.length <= 2) return heads.some((h) => h.startsWith(d));
        return heads.includes(d.slice(0, 2));
    }

    function isWildlandsCoordTyping(raw) {
        const s = normText(raw);
        if (!s || /[a-zA-Z]/.test(s) || !COORD_CHARS_RE.test(s)) return false;
        const digits = onlyDigits(s);
        if (!digits) return false;
        if (/[.,;/\-]/.test(s) || /\d\s+\d/.test(s) || /\d\s+$/.test(s)) return true;
        return isBoliviaCoordPrefix(digits);
    }

    function formatBoliviaCoordDigits(digits, addTrailingDot) {
        const d = String(digits || '').slice(0, 6);
        if (!d) return '';
        if (d.length === 1) return '-' + d;
        if (d.length === 2) return '-' + d + (addTrailingDot ? '.' : '');
        return '-' + d.slice(0, 2) + '.' + d.slice(2);
    }

    function splitWildlandsCoordParts(raw) {
        const s = normText(raw).trim();
        let m = s.match(/^(.*?)[,;/](.*)$/);
        if (!m) m = s.match(/^(.*\d)\s+(.*)$/);
        if (!m && /\d\s+$/.test(normText(raw))) m = [null, s, ''];
        if (m) {
            return {
                latDigits: onlyDigits(m[1]).slice(0, 6),
                longDigits: onlyDigits(m[2]).slice(0, 6),
                split: true
            };
        }
        const digits = onlyDigits(s);
        if (digits.length > 6) {
            return { latDigits: digits.slice(0, 6), longDigits: digits.slice(6, 12), split: true };
        }
        return { latDigits: digits.slice(0, 6), longDigits: '', split: false };
    }

    function isCoordDelete(value, meta) {
        const inputType = meta && meta.inputType != null ? String(meta.inputType) : '';
        if (inputType.indexOf('delete') === 0) return true;
        const prev = meta && meta.previousValue;
        if (!inputType && prev != null && String(value || '').length < String(prev).length) return true;
        return !!(meta && meta.deleting);
    }

    // Turn digit-only Wildlands coord entry into "-16.4989, -62.9937".
    // Letter / code / "#" searches are returned unchanged. Deletes never re-append
    // a trailing "." or ", -", so backspace and clear keep working.
    function formatWildlandsCoordInput(raw, meta) {
        const original = raw == null ? '' : String(raw);
        if (!original) return '';
        if (/[a-zA-Z]/.test(original)) return original;
        if (isCoordDelete(original, meta)) return original;
        if (!isWildlandsCoordTyping(original)) return original;

        const parts = splitWildlandsCoordParts(original);
        if (!parts.latDigits) return original;
        let out = formatBoliviaCoordDigits(parts.latDigits, true);
        if (parts.split) {
            out += ', ';
            out += parts.longDigits ? formatBoliviaCoordDigits(parts.longDigits, true) : '-';
        }
        return out;
    }

    function caretAfterCoordDigits(formatted, digitCount) {
        const s = String(formatted || '');
        if (digitCount <= 0) return s.charAt(0) === '-' ? 1 : 0;
        let seen = 0;
        for (let i = 0; i < s.length; i++) {
            if (s.charAt(i) >= '0' && s.charAt(i) <= '9') {
                seen++;
                if (seen >= digitCount) return i + 1;
            }
        }
        return s.length;
    }

    function coordCaretAfterFormat(raw, formatted, selectionStart) {
        const src = String(raw || '');
        const out = String(formatted || '');
        if (selectionStart == null || selectionStart >= src.length) return out.length;
        const digitsBefore = src.slice(0, selectionStart).replace(/\D/g, '').length;
        return caretAfterCoordDigits(out, digitsBefore);
    }

    return {
        RADIUS_KM,
        isGeo,
        parsePairFromText,
        itemCoords,
        boundsOf,
        parseSearchQuery,
        haversineKm,
        formatKm,
        rankNearby,
        isWildlandsCoordTyping,
        formatWildlandsCoordInput,
        caretAfterCoordDigits,
        coordCaretAfterFormat
    };
});
