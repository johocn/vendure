/**
 * 交接格口（P1）：交接点可配置若干组前缀格口（如 A-01..A-10），
 * 第一段送达交接点时按占用情况分配一个格口号，第二段骑手按格口找货，减少翻找与错拿。
 *
 * 这里只放纯函数：配置归一/校验、格口号格式化、空闲格口挑选，便于单测。
 * 占用查询（读在途订单 handoverSlot）留在 hall.service，避免纯函数依赖数据库。
 */
/** 交接点格口规则：prefix 前缀（落库统一大写），count 该前缀下的格口数量 */
export interface HandoverSlotRule {
    prefix: string;
    count: number;
}
/** 格口前缀最大长度：过长会把骑手端标签挤爆 */
export declare const HANDOVER_SLOT_PREFIX_MAX = 6;
/** 单组格口最大数量（两位数足够校园交接点使用） */
export declare const HANDOVER_SLOT_MAX_COUNT = 99;
/**
 * 归一/校验格口规则（后台配置入口）：
 * - null/undefined → 空数组（等于不启用格口）；
 * - 必须是数组，每项 {prefix, count}；
 * - prefix 去空格转大写、长度 ≤6，且同交接点内不可重复；
 * - count 为 1-99 的整数。
 * 校验失败抛 Error（调用方转成 UserInputError 并带上下文）。
 */
export declare function normalizeHandoverSlots(raw: unknown): HandoverSlotRule[];
/** 第 index（1 起）个格口号：A + 1 → 'A-01' */
export declare function handoverSlotLabel(rule: HandoverSlotRule, index: number): string;
/** 按规则展开全部格口号（前缀顺序 × 序号升序） */
export declare function handoverSlotLabels(rules: HandoverSlotRule[] | null | undefined): string[];
/**
 * 挑选第一个空闲格口；全部占用返回 null（不阻塞入厅，只记为无格口）。
 * 占用值按大写去空格比较，兼容历史配置改大小写前的数据。
 */
export declare function pickFreeHandoverSlot(rules: HandoverSlotRule[] | null | undefined, occupied: Iterable<string> | null | undefined): string | null;
