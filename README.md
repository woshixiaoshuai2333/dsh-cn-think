# dsh-cn-think

让模型用中文思考。往 system prompt 注册一段「思考/推理用简体中文」的要求，并在设置页给出开关与运行状态。

源码与问题反馈：<https://github.com/woshixiaoshuai2333/dsh-cn-think> · npm：<https://www.npmjs.com/package/dsh-cn-think>

- 开关：设置 → 中文思考，改动即时生效，下一条消息起使用新设置。
- 状态：页面会显示插件是否被内核接受、提示段落是否注册、宿主插件运行时长。
- 配置：`~/.dsh/dsh-cn-think/config.json`（`{"enabled": true}`），可以直接手改。

## 安装

要求 DSH >= 0.3.0-rc.1。

```bash
# 从 npm 安装
dsh plugin --profile desktop add dsh-cn-think

# 或从本地源码安装
dsh plugin --profile desktop add "file:D:/path/to/dsh-cn-think"
```

装完刷新一次页面（客户端插件的设置页需要重新加载才出现）。

## 原理

DSH 每次组装系统提示时都会重读插件注册的段落，所以这条要求不会像写进 `AGENTS.md` 那样被上下文压缩挤掉，也不会随对话变长而衰减。

## 限制

- 这是提示词层面的约束，模型仍可能偶尔不严格遵守。
- 只影响思考语言，不改变回复语言以外的模型行为。
