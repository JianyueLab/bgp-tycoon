/** RIR and vendor-x mail (game `registry/index.ts`, `vendorx.ts`). */
export const systemMail = {
  "mail.rir.approved.subject": "[{app}] IPv{af} 分配已批准：{prefix}",
  "mail.rir.approved.body": `您的申请 {app} 已获批准。{prefix} 现已登记在 AS{asn} 名下。

宣告之前，请在 RIR 门户中创建 {route} 对象和 ROA：
上游和 route server 会根据 IRR 数据生成前缀过滤器，并丢弃 RPKI invalid 的路由。

RIR 地址管理员`,
  "mail.rir.info.subject": "[{app}] 需要补充信息",
  "mail.rir.info.body": `您提交的申请 {app}（IPv{af} /{len}）暂无法批准。

请在 RIR 门户中回复更完整的理由（这些地址的用途，至少 40 个字符），
或者申请更小的地址块：我们最多分配您现有地址的两倍再加一个地址块（/{block}）。

RIR 地址管理员`,
  "mail.vxRollback.subject": "{dev}：commit confirmed 未被确认，已回滚",
  "mail.vxRollback.body": `{host} 上最近一次提交是 'commit confirmed'，但没有人及时确认。
之前的配置已重新生效（rollback 1 中保存着未确认的那份）。

要在 'commit confirmed' 之后保留改动，请在截止前再运行一次 'commit'。`,
} as const;
