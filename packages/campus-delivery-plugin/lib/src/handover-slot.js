"use strict";
/**
 * 交接格口（P1）：交接点可配置若干组前缀格口（如 A-01..A-10），
 * 第一段送达交接点时按占用情况分配一个格口号，第二段骑手按格口找货，减少翻找与错拿。
 *
 * 这里只放纯函数：配置归一/校验、格口号格式化、空闲格口挑选，便于单测。
 * 占用查询（读在途订单 handoverSlot）留在 hall.service，避免纯函数依赖数据库。
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.HANDOVER_SLOT_MAX_COUNT = exports.HANDOVER_SLOT_PREFIX_MAX = void 0;
exports.normalizeHandoverSlots = normalizeHandoverSlots;
exports.handoverSlotLabel = handoverSlotLabel;
exports.handoverSlotLabels = handoverSlotLabels;
exports.pickFreeHandoverSlot = pickFreeHandoverSlot;
/** 格口前缀最大长度：过长会把骑手端标签挤爆 */
exports.HANDOVER_SLOT_PREFIX_MAX = 6;
/** 单组格口最大数量（两位数足够校园交接点使用） */
exports.HANDOVER_SLOT_MAX_COUNT = 99;
/**
 * 归一/校验格口规则（后台配置入口）：
 * - null/undefined → 空数组（等于不启用格口）；
 * - 必须是数组，每项 {prefix, count}；
 * - prefix 去空格转大写、长度 ≤6，且同交接点内不可重复；
 * - count 为 1-99 的整数。
 * 校验失败抛 Error（调用方转成 UserInputError 并带上下文）。
 */
function normalizeHandoverSlots(raw) {
    var _a;
    if (raw == null)
        return [];
    if (!Array.isArray(raw))
        throw new Error('格口配置必须是数组');
    const out = [];
    const seen = new Set();
    for (const item of raw) {
        if (!item || typeof item !== 'object' || Array.isArray(item)) {
            throw new Error('格口配置项必须是 {prefix, count} 对象');
        }
        const prefix = String((_a = item.prefix) !== null && _a !== void 0 ? _a : '').trim().toUpperCase();
        if (!prefix)
            throw new Error('格口前缀不能为空');
        if (prefix.length > exports.HANDOVER_SLOT_PREFIX_MAX) {
            throw new Error(`格口前缀不能超过 ${exports.HANDOVER_SLOT_PREFIX_MAX} 个字符`);
        }
        if (seen.has(prefix))
            throw new Error(`格口前缀 ${prefix} 重复`);
        const count = Number(item.count);
        if (!Number.isInteger(count) || count < 1 || count > exports.HANDOVER_SLOT_MAX_COUNT) {
            throw new Error(`格口数量必须为 1-${exports.HANDOVER_SLOT_MAX_COUNT} 的整数`);
        }
        seen.add(prefix);
        out.push({ prefix, count });
    }
    return out;
}
/** 第 index（1 起）个格口号：A + 1 → 'A-01' */
function handoverSlotLabel(rule, index) {
    return `${rule.prefix}-${String(index).padStart(2, '0')}`;
}
/** 按规则展开全部格口号（前缀顺序 × 序号升序） */
function handoverSlotLabels(rules) {
    const labels = [];
    for (const rule of rules !== null && rules !== void 0 ? rules : []) {
        for (let i = 1; i <= rule.count; i++)
            labels.push(handoverSlotLabel(rule, i));
    }
    return labels;
}
/**
 * 挑选第一个空闲格口；全部占用返回 null（不阻塞入厅，只记为无格口）。
 * 占用值按大写去空格比较，兼容历史配置改大小写前的数据。
 */
function pickFreeHandoverSlot(rules, occupied) {
    const used = new Set(Array.from(occupied !== null && occupied !== void 0 ? occupied : [], s => String(s !== null && s !== void 0 ? s : '').trim().toUpperCase()).filter(Boolean));
    for (const label of handoverSlotLabels(rules)) {
        if (!used.has(label))
            return label;
    }
    return null;
}
//# sourceMappingURL=handover-slot.js.map