/*
 * 题库：直接 import data/questions.json（Vite 原生支持 JSON，不需要 fetch）。
 * 双击打开时也不会有跨源问题——构建产物把这份数据内联进了单文件。
 */
import bank from "../../data/questions.json";

export default bank;
