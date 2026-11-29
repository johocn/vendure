// P3-1 骑手动态激励（纯函数，便于单测）：
// - 高峰时段奖：送达时刻落在配置窗口内，按单加奖
// - 预约兑现奖：第二段骑手预约了接力单并实际送达（relayReservedRiderId === 本单骑手）
// - 当日冲单奖：当日完成单数「刚好跨过」档位时一次性发放（每档只发一次，靠单量单调递增保证幂等）
// 金额单位统一为分；时间窗口按东八区（校园时区，无夏令时）判定。

/** 单个高峰时段：HH:mm，结束时间不含；start > end 视为跨零点 */
export interface RiderPeakWindow {
    start: string;
    end: string;
}

export interface RiderIncentiveConfig {
    enabled: boolean;
    peak: { windows: RiderPeakWindow[]; bonusPerOrder: number };
    reservation: { bonusPerOrder: number };
    /** 按 minOrders 升序；达到当日第 N 单时发一次 */
    dailyTiers: Array<{ minOrders: number; bonus: number }>;
}

/** 单笔奖励上限（分）：防止脏配置把分成放大到离谱水平 */
export const RIDER_INCENTIVE_MAX_BONUS = 100_000;
/** 单档冲单奖的最小单量：0/负数无意义 */
const MAX_DAILY_TIER_ORDERS = 200;

const HHMM = /^([01]\d|2[0-3]):([0-5]\d)$/;

/** 'HH:mm' → 当日分钟数；非法返回 null */
export function clockMinutes(text: unknown): number | null {
    const m = HHMM.exec(String(text ?? '').trim());
    if (!m) return null;
    return Number(m[1]) * 60 + Number(m[2]);
}

/** 东八区自然日：由 UTC 毫秒偏移固定 +8h 得到（中国无夏令时） */
const CHINA_OFFSET_MS = 8 * 3600_000;

/** 东八区当日分钟数（00:00 = 0） */
export function chinaMinutesOf(date: Date): number {
    const shifted = new Date(date.getTime() + CHINA_OFFSET_MS);
    return shifted.getUTCHours() * 60 + shifted.getUTCMinutes();
}

/** 东八区自然日区间 [start, end)：用于统计「当日已完成单数」 */
export function chinaDayRange(date: Date): { start: Date; end: Date } {
    const shifted = new Date(date.getTime() + CHINA_OFFSET_MS);
    const startMs = Date.UTC(shifted.getUTCFullYear(), shifted.getUTCMonth(), shifted.getUTCDate()) - CHINA_OFFSET_MS;
    return { start: new Date(startMs), end: new Date(startMs + 86_400_000) };
}

/** 分钟是否落在窗口内（结束不含；start > end 视为跨零点） */
export function inPeakWindow(minutes: number, window: RiderPeakWindow): boolean {
    const start = clockMinutes(window.start);
    const end = clockMinutes(window.end);
    if (start == null || end == null || start === end) return false;
    return start < end ? minutes >= start && minutes < end : minutes >= start || minutes < end;
}

function asInt(value: unknown, field: string, min: number, max: number): number {
    const v = Number(value ?? 0);
    if (!Number.isInteger(v) || v < min || v > max) {
        throw new Error(`${field} 必须为 ${min}-${max} 的整数`);
    }
    return v;
}

function asBonus(value: unknown, field: string): number {
    return asInt(value, field, 0, RIDER_INCENTIVE_MAX_BONUS);
}

/**
 * 严格校验并归一激励配置（后台写入用）。
 * null / 空对象 → null（等价关闭）；结构非法直接抛错，避免脏 JSON 静默失效。
 */
export function normalizeRiderIncentive(raw: unknown): RiderIncentiveConfig | null {
    if (raw == null) return null;
    if (typeof raw === 'string') {
        const text = raw.trim();
        if (!text) return null;
        let parsed: unknown;
        try {
            parsed = JSON.parse(text);
        } catch {
            throw new Error('riderIncentive 必须是合法 JSON');
        }
        return normalizeRiderIncentive(parsed);
    }
    if (typeof raw !== 'object' || Array.isArray(raw)) throw new Error('riderIncentive 必须是对象');
    const src = raw as any;
    const peakSrc = src.peak ?? {};
    const windowsRaw = peakSrc.windows ?? [];
    if (!Array.isArray(windowsRaw)) throw new Error('peak.windows 必须是数组');
    const windows: RiderPeakWindow[] = windowsRaw.map((w: any, i: number) => {
        if (!w || typeof w !== 'object') throw new Error(`第 ${i + 1} 个高峰时段格式不合法`);
        const start = String(w.start ?? '').trim();
        const end = String(w.end ?? '').trim();
        if (clockMinutes(start) == null || clockMinutes(end) == null) {
            throw new Error(`第 ${i + 1} 个高峰时段必须是 HH:mm 格式`);
        }
        if (start === end) throw new Error(`第 ${i + 1} 个高峰时段起止时间不能相同`);
        return { start, end };
    });
    const tiersRaw = src.dailyTiers ?? [];
    if (!Array.isArray(tiersRaw)) throw new Error('dailyTiers 必须是数组');
    const tierMap = new Map<number, number>();
    for (const [i, t] of tiersRaw.entries()) {
        if (!t || typeof t !== 'object') throw new Error(`第 ${i + 1} 个冲单档位格式不合法`);
        const minOrders = asInt((t as any).minOrders, `第 ${i + 1} 个冲单档位单量`, 1, MAX_DAILY_TIER_ORDERS);
        // 同档位重复时后写覆盖（后台重复提交容错），不静默产生双奖
        tierMap.set(minOrders, asBonus((t as any).bonus, `第 ${i + 1} 个冲单档位金额`));
    }
    const dailyTiers = [...tierMap.entries()]
        .map(([minOrders, bonus]) => ({ minOrders, bonus }))
        .sort((a, b) => a.minOrders - b.minOrders);
    return {
        enabled: !!src.enabled,
        peak: {
            windows,
            bonusPerOrder: asBonus(peakSrc.bonusPerOrder, '高峰时段奖金额'),
        },
        reservation: {
            bonusPerOrder: asBonus(src.reservation?.bonusPerOrder, '预约兑现奖金额'),
        },
        dailyTiers,
    };
}

/** 运行时宽松解析：脏配置按「未配置」处理，不阻断送达 */
export function parseRiderIncentive(raw: unknown): RiderIncentiveConfig | null {
    try {
        return normalizeRiderIncentive(raw);
    } catch {
        return null;
    }
}

export interface RiderIncentiveInput {
    config: RiderIncentiveConfig | null;
    /** 本单送达时间（东八区判定高峰窗口） */
    deliveredAt: Date;
    /** 本单送达前，该骑手当日（东八区）已完成单数 */
    completedToday: number;
    /** 本单是否由预约接力单的预约骑手兑现 */
    isReservationFulfilled: boolean;
}

export interface RiderIncentiveResult {
    /** 本单应加发的激励（分） */
    bonus: number;
    /** 命中原因（运营可读，落 bonusNote 留痕） */
    note: string;
}

const yuan = (fen: number) => `${(fen / 100).toFixed(2)} 元`;

/**
 * 计算本单激励：返回加发金额与命中原因。
 * 冲单奖只在「本单使当日单量刚好跨过档位」时发放：completedToday < minOrders <= completedToday + 1。
 * 多档位理论上只可能命中一档（单量每次只 +1），取命中的最高档兜底。
 */
export function computeRiderIncentive(input: RiderIncentiveInput): RiderIncentiveResult {
    const cfg = input.config;
    if (!cfg?.enabled) return { bonus: 0, note: '' };
    const reasons: string[] = [];
    let bonus = 0;

    const minutes = chinaMinutesOf(input.deliveredAt);
    if (cfg.peak.bonusPerOrder > 0 && cfg.peak.windows.some(w => inPeakWindow(minutes, w))) {
        bonus += cfg.peak.bonusPerOrder;
        reasons.push(`高峰时段奖 +${yuan(cfg.peak.bonusPerOrder)}`);
    }

    if (cfg.reservation.bonusPerOrder > 0 && input.isReservationFulfilled) {
        bonus += cfg.reservation.bonusPerOrder;
        reasons.push(`预约兑现奖 +${yuan(cfg.reservation.bonusPerOrder)}`);
    }

    const completed = Math.max(0, Math.floor(Number(input.completedToday) || 0));
    const after = completed + 1;
    const hit = cfg.dailyTiers
        .filter(t => t.bonus > 0 && completed < t.minOrders && after >= t.minOrders)
        .pop();
    if (hit) {
        bonus += hit.bonus;
        reasons.push(`当日第 ${hit.minOrders} 单冲单奖 +${yuan(hit.bonus)}`);
    }

    return { bonus, note: reasons.join('；') };
}
