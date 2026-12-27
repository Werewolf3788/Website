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

    // Wildlands / Bolivia: lat is always -1x.xxx(x) or -2x.xxx(x), long is -5x.xxx(x) or -6x.xxx(x).
    // Digit-only entry (phone/tablet) becomes "-16.4989, -62.9937". Letters mean a name/code search.
    const WILDLANDS_COORD_MAX_DIGITS = 6; // 2 integer + up to 4 decimal

    function isWildlandsCoordTyping(raw) {
        const s = String(raw || '');
        if (!s || /[a-zA-Z]/.test(s)) return false;
        return /\d/.test(s) || /^[-+.,;/\s−–—]*$/.test(s);
    }

    function wildlandsCoordDeleting(opts, raw) {
        const inputType = opts && opts.inputType ? String(opts.inputType) : '';
        if (inputType.startsWith('delete')) return true;
        if (opts && opts.prevValue != null && String(raw).length < String(opts.prevValue).length) return true;
        return false;
    }

    function splitWildlandsCoordDigits(raw) {
        const s = normText(raw);
        const digits = s.replace(/\D/g, '');
        let seenDigits = 0;
        let splitAt = -1;
        let sawLatDecimalDigit = false;
        let latDigitCount = 0;
        for (let i = 0; i < s.length; i++) {
            const ch = s[i];
            if (/\d/.test(ch)) {
                seenDigits++;
                if (splitAt < 0) {
                    latDigitCount++;
                    if (latDigitCount > 2) sawLatDecimalDigit = true;
                }
                continue;
            }
            if (splitAt >= 0 || seenDigits < 2) continue;
            if (/[,;/\s]/.test(ch)) {
                splitAt = seenDigits;
                break;
            }
            // A minus after the latitude value starts longitude: "-16.4989-62..."
            if (ch === '-' && (sawLatDecimalDigit || seenDigits >= 5)) {
                splitAt = seenDigits;
                break;
            }
        }
        let latDigits, lngDigits;
        if (splitAt >= 0) {
            latDigits = digits.slice(0, splitAt);
            lngDigits = digits.slice(splitAt);
        } else if (digits.length > WILDLANDS_COORD_MAX_DIGITS) {
            latDigits = digits.slice(0, WILDLANDS_COORD_MAX_DIGITS);
            lngDigits = digits.slice(WILDLANDS_COORD_MAX_DIGITS);
        } else {
            latDigits = digits;
            lngDigits = '';
        }
        return {
            latDigits: latDigits.slice(0, WILDLANDS_COORD_MAX_DIGITS),
            lngDigits: lngDigits.slice(0, WILDLANDS_COORD_MAX_DIGITS),
            explicitSplit: splitAt >= 0
        };
    }

    function formatWildlandsCoordPart(digits, deleting) {
        if (!digits) return '';
        if (digits.length <= 2) {
            if (digits.length === 2 && !deleting) return `-${digits}.`;
            return `-${digits}`;
        }
        return `-${digits.slice(0, 2)}.${digits.slice(2)}`;
    }

    function formatWildlandsSearchInput(raw, opts) {
        const s = raw == null ? '' : String(raw);
        if (!s) return '';
        if (/[a-zA-Z]/.test(s)) return s;
        const deleting = wildlandsCoordDeleting(opts, s);
        const digitsOnly = s.replace(/\D/g, '');
        if (!digitsOnly) {
            if (deleting) return '';
            return /[-−–—]/.test(s) ? '-' : '';
        }
        const parts = splitWildlandsCoordDigits(s);
        const lat = formatWildlandsCoordPart(parts.latDigits, deleting);
        if (!parts.lngDigits) {
            const latComplete = parts.latDigits.length >= WILDLANDS_COORD_MAX_DIGITS
                || (parts.explicitSplit && parts.latDigits.length >= 2);
            if (latComplete && !deleting) return `${lat.replace(/\.$/, '')}, -`;
            return lat;
        }
        const lng = formatWildlandsCoordPart(parts.lngDigits, deleting);
        return `${formatWildlandsCoordPart(parts.latDigits, true)}, ${lng}`;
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

    // Typing at the end keeps the caret after auto-inserted ", -" so the next digit
    // goes into longitude. Mid-field edits keep the same digit index.
    function coordCaretAfterFormat(raw, formatted, selectionStart) {
        const src = String(raw || '');
        const out = String(formatted || '');
        if (selectionStart == null || selectionStart >= src.length) return out.length;
        const digitsBefore = src.slice(0, selectionStart).replace(/\D/g, '').length;
        return caretAfterCoordDigits(out, digitsBefore);
    }

    function looksLikeWildlandsBounds(bounds) {
        return !!(bounds && bounds.n
            && bounds.maxLat < 0 && bounds.minLat > -30
            && bounds.maxLong < -40 && bounds.minLong > -80);
    }

    function expandWildlandsDigitQuery(raw, bounds) {
        const s = normText(raw).trim();
        if (!s || /[a-zA-Z]/.test(s) || !looksLikeWildlandsBounds(bounds)) return s;
        const digits = s.replace(/\D/g, '');
        if (digits.length < 6) return s;
        const formatted = formatWildlandsSearchInput(s, { inputType: 'insertFromPaste' });
        return formatted || s;
    }

    function parseSearchQuery(raw, bounds) {
        const expanded = expandWildlandsDigitQuery(raw, bounds);
        const s = normText(expanded).trim();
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

    // Initial bearing from a to b, 0° = north, clockwise. Works in every hemisphere:
    // a less-negative latitude is north, a less-negative longitude is east.
    function bearingDeg(a, b) {
        if (!a || !b) return NaN;
        const lat1 = Number(a.lat), lng1 = Number(a.long != null ? a.long : a.lng);
        const lat2 = Number(b.lat), lng2 = Number(b.long != null ? b.long : b.lng);
        if (!isGeo(lat1, lng1) || !isGeo(lat2, lng2)) return NaN;
        const toRad = (d) => d * Math.PI / 180;
        const φ1 = toRad(lat1), φ2 = toRad(lat2);
        const Δλ = toRad(lng2 - lng1);
        const y = Math.sin(Δλ) * Math.cos(φ2);
        const x = Math.cos(φ1) * Math.sin(φ2) - Math.sin(φ1) * Math.cos(φ2) * Math.cos(Δλ);
        return (Math.atan2(y, x) * 180 / Math.PI + 360) % 360;
    }

    const COMPASS8 = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
    function compass8(deg) {
        if (!Number.isFinite(deg)) return '';
        const norm = ((deg % 360) + 360) % 360;
        return COMPASS8[Math.round(norm / 45) % 8];
    }

    function formatKm(km) {
        if (!Number.isFinite(km)) return '';
        if (km < 1) return `${Math.round(km * 1000)} m`;
        return `${km < 10 ? km.toFixed(1) : Math.round(km)} km`;
    }

    function formatNearby(km, dir) {
        const dist = formatKm(km);
        if (!dist) return '';
        return dir ? `${dist} ${dir}` : dist;
    }

    function rankNearby(query, items, opts) {
        const radiusKm = opts && opts.radiusKm != null ? opts.radiusKm : RADIUS_KM;
        const ranked = [];
        (items || []).forEach((it) => {
            const c = itemCoords(it);
            if (!c) return;
            const km = haversineKm(query, c);
            if (km <= radiusKm) {
                const bearing = bearingDeg(query, c);
                ranked.push({ item: it, km, lat: c.lat, long: c.long, bearing, dir: compass8(bearing) });
            }
        });
        ranked.sort((a, b) => a.km - b.km || String(a.item.code || a.item.id || '').localeCompare(String(b.item.code || b.item.id || '')));
        return ranked;
    }

    return {
        RADIUS_KM,
        isGeo,
        parsePairFromText,
        itemCoords,
        boundsOf,
        parseSearchQuery,
        formatWildlandsSearchInput,
        isWildlandsCoordTyping,
        caretAfterCoordDigits,
        coordCaretAfterFormat,
        haversineKm,
        bearingDeg,
        compass8,
        formatKm,
        formatNearby,
        rankNearby
    };
});
