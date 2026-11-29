/**
 * 多单路径排序（先取后送）：纯函数模块，不依赖 Nest / TypeORM。
 *
 * 输入是骑手手上在途单已解析好的取/送点（由 CampusRoutePlanService 用 riderNav 填充），
 * 输出是物理停靠点顺序 + 每站操作（取/送）+ ETA。
 *
 * 硬约束：同一订单的取货停靠必须早于其送达停靠（先取后送）。
 * 规模小（停靠点 ≤ 16）用状态压缩 DP 求精确解；否则贪心最近邻 + 2-opt 局部搜索。
 *
 * 软约束：
 *  - 催单：还有未访问的催单站时，绕去非催单站记惩罚；
 *  - 时段截止：按预计到达时间计算超时分钟数并记惩罚，已超时的站点同时输出 lateMin。
 *
 * 距离由调用方提供：同步版用直线距离 × 路网系数；异步版可先取腾讯地图真实矩阵，
 * 取不到时自动回退直线距离，绝不阻断导航。
 */
import { haversineMeters } from './route-matrix';

export type RouteStopKind = 'pickup' | 'dropoff';

export interface RoutePoint {
    name: string;
    address?: string | null;
    lat: number;
    lng: number;
}

/** 参与排序的单：取/送点已按接力段位解析完成；缺点的原因由调用方给出 */
export interface RoutePlanOrder {
    orderId: string;
    orderCode: string;
    deliveryStatus: 'assigned' | 'in_progress';
    /** 接力段位：1=店铺→交接点，2=交接点→楼栋；非接力单恒为 1 */
    leg: 1 | 2;
    pickup: RoutePoint | null;
    dropoff: RoutePoint | null;
    /** 催单加权：在代价里给予固定惩罚，促使尽早完成 */
    urged?: boolean;
    /** 送达时段截止（epoch ms，取 delivery_slot 结束时间）；只作用于送达停靠点 */
    deadlineAt?: number | null;
    /** pickup 为 null 时的可读原因（缺店铺坐标 / 缺交接点坐标等） */
    pickupMissingReason?: string;
    /** dropoff 为 null 时的可读原因 */
    dropoffMissingReason?: string;
}

export interface RoutePlanSkipped {
    orderId: string;
    orderCode: string;
    reason: string;
}

export interface RoutePlanOp {
    orderId: string;
    orderCode: string;
    kind: RouteStopKind;
    leg: 1 | 2;
}

export interface PlannedRouteStop {
    /** 1 起的物理停靠顺序 */
    seq: number;
    name: string;
    address: string | null;
    lat: number;
    lng: number;
    /** 同一坐标合并后的操作，取货在前、送达在后 */
    ops: RoutePlanOp[];
    /** 到达该站的累计预计时间（分钟），含此前各站服务时长 */
    etaMin: number;
    /** 预计比时段截止晚多少分钟；0 表示未超时或无截止 */
    lateMin: number;
}

export interface RoutePlanResult {
    stops: PlannedRouteStop[];
    totalDistanceM: number;
    estMinutes: number;
    source: 'dp' | 'greedy_2opt' | 'empty';
    skipped: RoutePlanSkipped[];
}

export interface PlanOptions {
    /** 骑手当前位置（可选）；缺省表示从第一站开始计费 */
    start?: { lat: number; lng: number } | null;
    /** 规划基准时间（epoch ms），便于测试注入；缺省 Date.now() */
    now?: number;
}

/** 电动车平均速度（米/分钟） */
const SPEED_M_PER_MIN = 250;
/** 路网绕行系数：直线距离 → 实际骑行距离（仅在无真实矩阵时使用） */
const ROAD_FACTOR = 1.3;
/** 每站服务时长（分钟） */
const SERVICE_MIN: Record<RouteStopKind, number> = { pickup: 3, dropoff: 2 };
/** 催单惩罚（米等价）：还有未访问的催单站时，绕去非催单站额外记一笔 */
const URGED_PENALTY_M = 400;
/** 超时惩罚（米等价/分钟）：晚到 1 分钟等价多骑 1000 米，用于把临近截止的站提前 */
const LATE_PENALTY_M_PER_MIN = 1000;
/** 截止前保护窗口（分钟）与窗口内的轻惩罚，避免“差一点就超时”被排到最后 */
const DEADLINE_GUARD_MIN = 10;
const DEADLINE_GUARD_PENALTY_M = 200;
/** 停靠点合并精度：4 位小数约 11 米，同一交接点/同一楼栋会被合并 */
const MERGE_DECIMALS = 4;
/** DP 精确解上限：超出的停靠点数改用贪心 + 2-opt */
const MAX_EXACT_STOPS = 16;
const MAX_2OPT_ROUNDS = 50;

interface InternalStop {
    lat: number;
    lng: number;
    name: string;
    address: string | null;
    ops: RoutePlanOp[];
    /** 必须先访问的停靠点索引（该站含送达操作时，对应订单的取货站） */
    deps: number[];
    urged: boolean;
    /** 该站所有送达操作里最早的时段截止（epoch ms） */
    deadlineAt: number | null;
}

function coordKey(lat: number, lng: number): string {
    return `${lat.toFixed(MERGE_DECIMALS)},${lng.toFixed(MERGE_DECIMALS)}`;
}

function opServiceMinutes(kind: RouteStopKind): number {
    return SERVICE_MIN[kind] ?? 0;
}

/** 展开操作 → 合并同坐标停靠点 → 建立「取货先于送达」依赖 */
function buildStops(orders: RoutePlanOrder[]): { stops: InternalStop[]; skipped: RoutePlanSkipped[] } {
    const skipped: RoutePlanSkipped[] = [];
    const opsByKey = new Map<string, {
        point: RoutePoint;
        ops: RoutePlanOp[];
        urged: boolean;
        deadlineAt: number | null;
    }>();

    for (const o of orders) {
        const needPickup = o.deliveryStatus === 'assigned';
        if (needPickup && !o.pickup) {
            skipped.push({ orderId: o.orderId, orderCode: o.orderCode, reason: o.pickupMissingReason ?? '缺取货点坐标' });
            continue;
        }
        if (!o.dropoff) {
            skipped.push({ orderId: o.orderId, orderCode: o.orderCode, reason: o.dropoffMissingReason ?? '缺送达点坐标' });
            continue;
        }
        const add = (kind: RouteStopKind, point: RoutePoint) => {
            const key = coordKey(point.lat, point.lng);
            const bucket = opsByKey.get(key) ?? { point, ops: [], urged: false, deadlineAt: null };
            bucket.ops.push({ orderId: o.orderId, orderCode: o.orderCode, kind, leg: o.leg });
            bucket.urged = bucket.urged || !!o.urged;
            // 截止时间只约束送达：取货站不背时段
            if (kind === 'dropoff' && o.deadlineAt != null) {
                bucket.deadlineAt = bucket.deadlineAt == null
                    ? o.deadlineAt
                    : Math.min(bucket.deadlineAt, o.deadlineAt);
            }
            opsByKey.set(key, bucket);
        };
        if (needPickup && o.pickup) add('pickup', o.pickup);
        add('dropoff', o.dropoff);
    }

    const stops: InternalStop[] = [];
    for (const bucket of opsByKey.values()) {
        stops.push({
            lat: bucket.point.lat,
            lng: bucket.point.lng,
            name: bucket.point.name,
            address: bucket.point.address ?? null,
            // 同一站内取货操作排在送达操作之前，便于前端按序展示
            ops: bucket.ops.sort((a, b) => (a.kind === b.kind ? 0 : a.kind === 'pickup' ? -1 : 1)),
            deps: [],
            urged: bucket.urged,
            deadlineAt: bucket.deadlineAt,
        });
    }

    // 建立依赖：同一订单的取货站必须早于送达站；同站合并时视为已满足
    const orderStops = new Map<string, { pickup?: number; dropoff?: number }>();
    for (let i = 0; i < stops.length; i++) {
        for (const op of stops[i].ops) {
            const entry = orderStops.get(op.orderId) ?? {};
            if (op.kind === 'pickup') entry.pickup = i;
            else entry.dropoff = i;
            orderStops.set(op.orderId, entry);
        }
    }
    for (const { pickup, dropoff } of orderStops.values()) {
        if (pickup == null || dropoff == null || pickup === dropoff) continue;
        if (!stops[dropoff].deps.includes(pickup)) stops[dropoff].deps.push(pickup);
    }
    return { stops, skipped };
}

/** 该停靠点现在是否可访问：所有依赖的取货站已访问（同站依赖视为已满足） */
function isFeasible(stopIndex: number, visitedMask: number, stops: InternalStop[]): boolean {
    const deps = stops[stopIndex].deps;
    if (!deps.length) return true;
    return deps.every(dep => dep === stopIndex || (visitedMask & (1 << dep)) !== 0);
}

/** 单步软约束惩罚：催单优先 + 时段超时/临近截止 */
function stepPenalty(
    next: number,
    visitedMask: number,
    stops: InternalStop[],
    arrivalMin: number,
    nowMs: number,
): number {
    let penalty = 0;
    const stop = stops[next];

    if (!stop.urged) {
        const pendingUrged = stops.some((s, i) => s.urged && i !== next && !(visitedMask & (1 << i)));
        if (pendingUrged) penalty += URGED_PENALTY_M;
    }

    if (stop.deadlineAt != null) {
        const deadlineMin = (stop.deadlineAt - nowMs) / 60000; // 距现在多少分钟
        const slack = deadlineMin - arrivalMin;
        if (slack < 0) penalty += LATE_PENALTY_M_PER_MIN * -slack;
        else if (slack < DEADLINE_GUARD_MIN) {
            penalty += DEADLINE_GUARD_PENALTY_M * (1 - slack / DEADLINE_GUARD_MIN);
        }
    }
    return penalty;
}

/** 直线距离矩阵（含起点在 0 号位），统一转成米 */
function haversineMatrix(stops: InternalStop[], start: { lat: number; lng: number } | null): number[][] {
    const points = start ? [start, ...stops] : stops;
    const n = points.length;
    const dist: number[][] = Array.from({ length: n }, () => new Array<number>(n).fill(0));
    for (let i = 0; i < n; i++) {
        for (let j = i + 1; j < n; j++) {
            const d = haversineMeters(points[i], points[j]) * ROAD_FACTOR;
            dist[i][j] = d;
            dist[j][i] = d;
        }
    }
    return dist;
}

interface Evaluation {
    distance: number;
    arrivals: number[];
}

/** 按顺序评估：距离、到达时间（含各站服务时长），并累计软约束代价 */
function evaluateSequence(
    seq: number[],
    stops: InternalStop[],
    dist: number[][],
    startDist: number[] | null,
    nowMs: number,
): { eval: Evaluation; cost: number } {
    let distance = 0;
    let minutes = 0;
    let cost = 0;
    let mask = 0;
    const arrivals: number[] = [];

    for (let k = 0; k < seq.length; k++) {
        const stopIndex = seq[k];
        const travel = k === 0
            ? (startDist ? startDist[stopIndex] : 0)
            : dist[seq[k - 1]][stopIndex];
        distance += travel;
        minutes += travel / SPEED_M_PER_MIN;
        arrivals.push(minutes);
        cost += travel + stepPenalty(stopIndex, mask, stops, minutes, nowMs);
        mask |= 1 << stopIndex;
        minutes += stops[stopIndex].ops.reduce((sum, op) => sum + opServiceMinutes(op.kind), 0);
    }
    return { eval: { distance, arrivals }, cost };
}

/** 状态压缩 DP：停靠点 ≤ 16 时求「先取后送 + 软约束」下的最短路径（开放路径，不回起点） */
function planByDp(
    stops: InternalStop[],
    dist: number[][],
    startDist: number[] | null,
    nowMs: number,
): number[] {
    const m = stops.length;
    const size = 1 << m;
    const inf = Number.POSITIVE_INFINITY;
    const cost: Float64Array[] = Array.from({ length: size }, () => new Float64Array(m).fill(inf));
    const time: Float64Array[] = Array.from({ length: size }, () => new Float64Array(m).fill(inf));
    const parent: Int32Array = new Int32Array(size * m).fill(-1);

    for (let i = 0; i < m; i++) {
        if (!isFeasible(i, 0, stops)) continue;
        const travel = startDist ? startDist[i] : 0;
        const arrival = travel / SPEED_M_PER_MIN;
        cost[1 << i][i] = travel + stepPenalty(i, 0, stops, arrival, nowMs);
        time[1 << i][i] = arrival;
    }

    for (let mask = 1; mask < size; mask++) {
        for (let last = 0; last < m; last++) {
            if (!Number.isFinite(cost[mask][last])) continue;
            const depart = time[mask][last] + stops[last].ops.reduce((sum, op) => sum + opServiceMinutes(op.kind), 0);
            for (let next = 0; next < m; next++) {
                if (mask & (1 << next)) continue;
                if (!isFeasible(next, mask, stops)) continue;
                const travel = dist[last][next];
                const arrival = depart + travel / SPEED_M_PER_MIN;
                const nextMask = mask | (1 << next);
                const nextCost = cost[mask][last] + travel + stepPenalty(next, mask, stops, arrival, nowMs);
                // 代价更小优先；代价相同取更早到达，保证确定性
                if (nextCost < cost[nextMask][next] - 1e-6
                    || (Math.abs(nextCost - cost[nextMask][next]) <= 1e-6 && arrival < time[nextMask][next])) {
                    cost[nextMask][next] = nextCost;
                    time[nextMask][next] = arrival;
                    parent[nextMask * m + next] = last;
                }
            }
        }
    }

    const full = size - 1;
    let bestLast = -1;
    let bestCost = inf;
    for (let last = 0; last < m; last++) {
        if (cost[full][last] < bestCost) {
            bestCost = cost[full][last];
            bestLast = last;
        }
    }
    if (bestLast < 0) return stops.map((_, i) => i); // 理论不可达：依赖成环时按原序兜底

    const seq: number[] = [];
    let mask = full;
    let cur = bestLast;
    while (cur >= 0) {
        seq.push(cur);
        const prev = parent[mask * m + cur];
        mask &= ~(1 << cur);
        cur = prev;
    }
    return seq.reverse();
}

/** 贪心最近邻：每次在满足先取后送的候选里取代价最小者 */
function greedyOrder(
    stops: InternalStop[],
    dist: number[][],
    startDist: number[] | null,
    nowMs: number,
): number[] {
    const m = stops.length;
    let mask = 0;
    let cur: number | null = null;
    let minutes = 0;
    const seq: number[] = [];
    while (seq.length < m) {
        let best = -1;
        let bestCost = Number.POSITIVE_INFINITY;
        let bestArrival = 0;
        for (let i = 0; i < m; i++) {
            if (mask & (1 << i)) continue;
            if (!isFeasible(i, mask, stops)) continue;
            const travel = cur == null ? (startDist ? startDist[i] : 0) : dist[cur][i];
            const arrival = minutes + travel / SPEED_M_PER_MIN;
            const cost = travel + stepPenalty(i, mask, stops, arrival, nowMs);
            if (cost < bestCost) {
                bestCost = cost;
                best = i;
                bestArrival = arrival;
            }
        }
        if (best < 0) {
            // 无可行候选（依赖异常）：剩余按原序补齐，避免死循环
            for (let i = 0; i < m; i++) if (!(mask & (1 << i))) seq.push(i);
            break;
        }
        seq.push(best);
        mask |= 1 << best;
        minutes = bestArrival + stops[best].ops.reduce((sum, op) => sum + opServiceMinutes(op.kind), 0);
        cur = best;
    }
    return seq;
}

function satisfiesPrecedence(seq: number[], stops: InternalStop[]): boolean {
    const pos = new Array<number>(stops.length).fill(-1);
    seq.forEach((stopIndex, i) => { pos[stopIndex] = i; });
    return stops.every((stop, i) => stop.deps.every(dep => pos[dep] < pos[i]));
}

/** 2-opt：反转区间后整体校验先取后送，不满足则跳过 */
function twoOpt(
    seq: number[],
    stops: InternalStop[],
    dist: number[][],
    startDist: number[] | null,
    nowMs: number,
): number[] {
    let current = [...seq];
    let cost = evaluateSequence(current, stops, dist, startDist, nowMs).cost;
    for (let round = 0; round < MAX_2OPT_ROUNDS; round++) {
        let improved = false;
        for (let i = 0; i < current.length - 1; i++) {
            for (let j = i + 1; j < current.length; j++) {
                const candidate = [...current.slice(0, i), ...current.slice(i, j + 1).reverse(), ...current.slice(j + 1)];
                if (!satisfiesPrecedence(candidate, stops)) continue;
                const candidateCost = evaluateSequence(candidate, stops, dist, startDist, nowMs).cost;
                if (candidateCost + 1e-6 < cost) {
                    current = candidate;
                    cost = candidateCost;
                    improved = true;
                }
            }
        }
        if (!improved) break;
    }
    return current;
}

/** 统一求解入口：停靠点、距离矩阵（含起点偏移）、基准时间 → 有序结果 */
function solve(
    stops: InternalStop[],
    skipped: RoutePlanSkipped[],
    start: { lat: number; lng: number } | null,
    fullDist: number[][],
    nowMs: number,
): RoutePlanResult {
    if (!stops.length) {
        return { stops: [], totalDistanceM: 0, estMinutes: 0, source: 'empty', skipped };
    }

    const m = stops.length;
    const offset = start ? 1 : 0;
    const dist: number[][] = Array.from({ length: m }, (_, i) =>
        Array.from({ length: m }, (_, j) => fullDist[i + offset][j + offset]));
    const startDist = start ? stops.map((_, i) => fullDist[0][i + offset]) : null;

    const useDp = m <= MAX_EXACT_STOPS;
    let seq = useDp
        ? planByDp(stops, dist, startDist, nowMs)
        : greedyOrder(stops, dist, startDist, nowMs);
    if (!useDp) seq = twoOpt(seq, stops, dist, startDist, nowMs);

    const { eval: evaluation } = evaluateSequence(seq, stops, dist, startDist, nowMs);

    let elapsedMin = 0;
    const planned: PlannedRouteStop[] = seq.map((stopIndex, i) => {
        const stop = stops[stopIndex];
        elapsedMin = evaluation.arrivals[i];
        const lateMin = stop.deadlineAt == null
            ? 0
            : Math.max(0, Math.ceil(elapsedMin - (stop.deadlineAt - nowMs) / 60000));
        elapsedMin += stop.ops.reduce((sum, op) => sum + opServiceMinutes(op.kind), 0);
        return {
            seq: i + 1,
            name: stop.name,
            address: stop.address,
            lat: stop.lat,
            lng: stop.lng,
            ops: stop.ops,
            etaMin: Math.round(evaluation.arrivals[i]),
            lateMin,
        };
    });

    return {
        stops: planned,
        totalDistanceM: Math.round(evaluation.distance),
        estMinutes: Math.ceil(elapsedMin),
        source: useDp ? 'dp' : 'greedy_2opt',
        skipped,
    };
}

/**
 * 规划多单路线（同步版，直线距离 × 路网系数）。
 * @param orders 已解析取/送点的在途单
 * @param opts.start 骑手当前位置（可选）；缺省表示从第一站开始计费
 * @param opts.now 规划基准时间（epoch ms），缺省 Date.now()
 */
export function planRoute(orders: RoutePlanOrder[], opts: PlanOptions = {}): RoutePlanResult {
    const { stops, skipped } = buildStops(orders);
    const start = validStart(opts.start);
    const nowMs = opts.now ?? Date.now();
    return solve(stops, skipped, start, haversineMatrix(stops, start), nowMs);
}

export type DistanceMatrixProvider = (
    points: Array<{ lat: number; lng: number }>,
) => Promise<number[][] | null>;

/**
 * 规划多单路线（异步版）：优先用外部真实路网矩阵（腾讯地图），
 * 返回 null / 维度不符 / 抛错时回退直线距离，绝不阻断导航。
 */
export async function planRouteWithDistances(
    orders: RoutePlanOrder[],
    opts: PlanOptions,
    provider: DistanceMatrixProvider,
): Promise<RoutePlanResult> {
    const { stops, skipped } = buildStops(orders);
    const start = validStart(opts.start);
    const nowMs = opts.now ?? Date.now();
    if (!stops.length) return solve(stops, skipped, start, [], nowMs);

    const points = start ? [start, ...stops] : stops;
    let matrix: number[][] | null = null;
    if (points.length > 1) {
        try {
            matrix = await provider(points);
        } catch {
            matrix = null;
        }
    }
    const usable = matrix && matrix.length === points.length && matrix.every(row => row.length === points.length);
    return solve(stops, skipped, start, usable ? matrix! : haversineMatrix(stops, start), nowMs);
}

function validStart(point: { lat: number; lng: number } | null | undefined) {
    if (!point) return null;
    if (!Number.isFinite(point.lat) || !Number.isFinite(point.lng)) return null;
    return point;
}
