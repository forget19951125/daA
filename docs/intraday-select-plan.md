# 盘中选股界面 - 修改方案

基于通达信条件选股自动化脚本生成的 `tdx_selected_codes.txt`，在网站中增加「盘中选股」页面。

**当前实现**：仅展示股票代码、名称、盘中信号标签；点击行打开基本面分析弹窗（与日线信号页相同）。

---

## 一、整体架构

```
tdx-auto-selector.py (每5分钟) 
    → 生成 scripts/tdx_selected_codes.txt
    → 后端 intraday.getList 读取并补充 DB 数据
    → 前端 /intraday 页面展示
```

---

## 二、后端修改

### 1. 新增 tRPC 路由 `intraday`

**文件**: `server/routers.ts`

**新增内容**:
```ts
intraday: router({
  // 读取 tdx_selected_codes.txt，并用 stock_signals 补充名称/价格等
  getList: publicProcedure.query(async () => {
    const txtPath = path.join(process.cwd(), "scripts", "tdx_selected_codes.txt");
    const codes = await parseTdxCodesFile(txtPath);
    if (codes.length === 0) return { codes: [], enriched: [], updatedAt: null };
    
    // 从 stock_signals 取最新日期的信号数据补充（名称、收盘价、涨跌幅、行业等）
    const enriched = await enrichCodesFromSignals(codes);
    const stat = await fs.stat(txtPath).catch(() => null);
    
    return {
      codes,
      enriched,
      updatedAt: stat?.mtime ? stat.mtime.toISOString() : null,
    };
  }),
}),
```

**辅助函数**（可放在 `server/db.ts` 或新建 `server/intraday.ts`）:
- `parseTdxCodesFile(path)`: 解析 `['600001','000625']` 格式，返回 `string[]`
- `enrichCodesFromSignals(codes)`: 按 `stockCode` 查 `stock_signals` 最新 `signalDate` 记录，返回 `Array<{code, name?, closePrice?, changePercent?, industry?, ...}>`

### 2. 数据解析逻辑

`tdx_selected_codes.txt` 格式示例:
```
['600001', '000625', '300001']

# 共 3 只
```

解析方式: 读取第一行，用 `JSON.parse(line.replace(/'/g, '"'))` 转为数组。

### 3. 数据补充策略

| 数据项 | 来源 |
|--------|------|
| 代码 | txt 文件 |
| 名称、收盘价、涨跌幅、行业、市值 | `stock_signals` 表（取该 code 最新 signalDate 的一条） |
| 若 DB 无记录 | 仅显示代码，名称为「-」或代码本身 |

---

## 三、前端修改

### 1. 新增路由

**文件**: `client/src/App.tsx`

```tsx
<Route path="/intraday" component={IntradaySelectPage} />
```

### 2. 新增页面 `IntradaySelectPage`

**文件**: `client/src/pages/IntradaySelect.tsx`（新建）

**功能**:
- 顶部：标题「盘中选股」、最后更新时间（来自 `updatedAt`）
- 表格：代码、名称、昨收/最新价、涨跌幅、行业、市值、操作（加入自选、查看详情）
- 复用 `Home` 的表格风格、`AnalysisPanel`、`watchlist` 逻辑
- 刷新按钮：重新拉取 `intraday.getList`
- 空态：txt 不存在或 codes 为空时提示「暂无数据，请先运行通达信选股脚本」

### 3. 导航入口

**文件**: `client/src/pages/Home.tsx`

在 header 导航区（自选股旁）增加链接:
```tsx
<Link href="/intraday">
  <Button variant="ghost" size="sm">盘中选股</Button>
</Link>
```

---

## 四、文件变更清单

| 操作 | 文件路径 |
|------|----------|
| 修改 | `server/routers.ts` - 添加 intraday 路由 |
| 新建 | `server/intraday.ts` - parseTdxCodesFile, enrichCodesFromSignals |
| 修改 | `client/src/App.tsx` - 添加 /intraday 路由 |
| 新建 | `client/src/pages/IntradaySelect.tsx` - 盘中选股页面 |
| 修改 | `client/src/pages/Home.tsx` - 添加导航链接 |

---

## 五、实现顺序建议

1. **后端**: 实现 `parseTdxCodesFile`、`enrichCodesFromSignals`，添加 `intraday.getList`
2. **前端**: 创建 `IntradaySelect.tsx`，先做简单表格展示（代码+名称+更新时间）
3. **完善**: 接入自选股、分析面板、排序筛选
4. **导航**: 在 Home 加入入口

---

## 六、可选项（后续增强）

- **自动刷新**: 页面每 1～2 分钟轮询 `intraday.getList`（因为 tdx 脚本每 5 分钟更新一次）
- **盘中实时价**: 若需要实时行情，可对接 akshare 或外部行情 API，需单独设计
- **导出**: 支持导出当前列表为 CSV/Excel
