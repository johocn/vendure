/** 批量取距离矩阵；失败返回 null（调用方回退直线距离） */
export declare function tencentDistanceMatrix(points: Array<{
    lat: number;
    lng: number;
}>): Promise<number[][] | null>;
/** 单测用：清空缓存与失败冷却 */
export declare function clearDistanceMatrixCache(): void;
