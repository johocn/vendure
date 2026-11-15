import { ColumnType } from 'typeorm';

/**
 * 时间列类型：PostgreSQL 用 timestamptz，读写都是绝对时刻；
 * MySQL / MariaDB / SQLite 没有该类型，降级为 datetime。
 *
 * e2e 通过 DB 环境变量区分方言（postgres / mysql / mariadb / sqljs），
 * 未设置时按生产默认（PostgreSQL）处理。
 */
export const TIMESTAMP_COLUMN: ColumnType =
    !process.env.DB || process.env.DB === 'postgres' ? 'timestamptz' : 'datetime';

/** 时间列精度：MySQL 的 datetime 默认 0 位会截断毫秒，与 TypeORM 日期列默认 6 位对齐。 */
export const TIMESTAMP_PRECISION = 6;
