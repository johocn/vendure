/**
 * 结构化满减规则（店铺级）：按商品金额阶梯满减，替代 C 端从 promoText 自由文本正则解析。
 * 后台写入走 normalize（严格），C 端展示走 parse（宽松，脏配置不阻断首页/结算）。
 * 未配置时 C 端回落 promoText 文本解析，保持历史数据兼容。
 */

export interface PromoRule {
    /** 满减门槛（分，含） */
    thresholdFen: number;
    /** 立减金额（分） */
    discountFen: number;
}

/** 档位上限：超过 10 档不可维护 */
export const MAX_PROMO_RULES = 10;
/** 金额上限（分） */
const MAX_FEN = 10_000_000;

/** 后台写入：严格校验，非法项/重复门槛/减额不小于门槛直接抛错 */
export function normalizePromoRules(raw: unknown): PromoRule[] | null {
    if (raw == null || raw === '') return null;
    if (!Array.isArray(raw)) throw new Error('满减规则必须是数组');
    if (raw.length > MAX_PROMO_RULES) throw new Error(`满减规则最多 ${MAX_PROMO_RULES} 档`);
    const byThreshold = new Map<number, number>();
    for (const item of raw) {
        if (!item || typeof item !== 'object' || Array.isArray(item)) {
            throw new Error('满减规则每一项必须是 { thresholdFen, discountFen } 对象');
        }
        const thresholdFen = Number((item as any).thresholdFen);
        const discountFen = Number((item as any).discountFen);
        if (!Number.isInteger(thresholdFen) || thresholdFen <= 0 || thresholdFen > MAX_FEN) {
            throw new Error(`满减门槛必须为 1-${MAX_FEN} 的整数（分）`);
        }
        if (!Number.isInteger(discountFen) || discountFen <= 0 || discountFen > MAX_FEN) {
            throw new Error(`满减金额必须为 1-${MAX_FEN} 的整数（分）`);
        }
        if (discountFen >= thresholdFen) throw new Error(`满减金额（${discountFen}）必须小于门槛（${thresholdFen}）`);
        if (byThreshold.has(thresholdFen)) throw new Error(`满减门槛 ${thresholdFen} 重复`);
        byThreshold.set(thresholdFen, discountFen);
    }
    if (!byThreshold.size) return null;
    return [...byThreshold.entries()]
        .sort((a, b) => a[0] - b[0])
        .map(([thresholdFen, discountFen]) => ({ thresholdFen, discountFen }));
}

/** C 端展示：宽松解析（脏项丢弃、门槛去重、超 10 档截断），永不抛错 */
export function parsePromoRulesLoose(raw: unknown): PromoRule[] {
    if (!Array.isArray(raw)) return [];
    const seen = new Set<number>();
    const out: PromoRule[] = [];
    for (const item of raw) {
        if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
        const thresholdFen = Number((item as any).thresholdFen);
        const discountFen = Number((item as any).discountFen);
        if (!Number.isInteger(thresholdFen) || thresholdFen <= 0 || thresholdFen > MAX_FEN) continue;
        if (!Number.isInteger(discountFen) || discountFen <= 0 || discountFen > MAX_FEN) continue;
        if (discountFen >= thresholdFen) continue;
        if (seen.has(thresholdFen)) continue;
        seen.add(thresholdFen);
        out.push({ thresholdFen, discountFen });
        if (out.length >= MAX_PROMO_RULES) break;
    }
    return out.sort((a, b) => a.thresholdFen - b.thresholdFen);
}
