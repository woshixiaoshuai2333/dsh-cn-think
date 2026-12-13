# 发布手册：把 DSH 插件发到 npm 和 GitHub

这份是 `dsh-cn-think` 0.1.0 首发时踩出来的流程，下次发新插件（或这个插件的新版本）照着走。

## 一、发布前检查清单

在项目目录里逐条确认：

1. `package.json` 里 **不能有 `"private": true`**（有的话 npm 会直接拒绝发布）。
2. `version` 改成新版本号（第一次发可以 `0.1.0`）。
3. 字段齐全：`name`、`version`、`description`、`license`、`author`、`keywords`、`files`。
4. `files` 数组里要包含真正需要发布的目录/文件（`lib`、`locale`、`docs`、`README.md`、`LICENSE`、图标等）。
5. 仓库根目录要有 `LICENSE` 文件（MIT 就行）。
6. 试打包检查内容：

```powershell
cd D:\rea\dsh-cn-think
npm pack --dry-run --cache D:\rea\.npm-cache
```

看输出里文件清单对不对、有没有把源码杂物打进去。

## 二、npm 发布

```powershell
npm login          # 第一次需要，浏览器确认登录
npm publish        # 2FA 会要一次性验证码
```

**三个坑：**

1. **新包首发会被"暂存审核"。** 发出去后 npm 页面显示 `0.0.0-stage`，写着 "Temporary Holding Version"——这是正常流程，不是发错。真正的版本在人工审核队列里，**几小时到 48 小时**，结果发到账号绑定邮箱。审核期间：别重复发、别改版本号重发，否则排队更久。通过后 `0.0.0-stage` 会被自动替换。
2. **2FA 验证码**。`npm publish` 报 `EOTP` 时，加 `--otp=6位验证码` 重跑（30 秒内有效）。
3. **npm 缓存目录权限**。如果报 `EPERM` 写日志失败，加 `--cache D:\rea\.npm-cache` 换个可写目录。

验证是否上线：

```powershell
npm view dsh-cn-think version dist-tags.latest
```

`latest` 指向你的版本号 = 已上线。别人就能装了：

```bash
dsh plugin --profile desktop add dsh-cn-think
```

## 三、GitHub 仓库

1. 网页建仓库：`https://github.com/new`，名字同包名，选 **Public**，不要勾 README/.gitignore（空仓库，否则 push 冲突）。
2. 本地初始化并推送：

```powershell
cd D:\rea\dsh-cn-think
git init -b main
git config user.name "你的GitHub用户名"
git config user.email "你的GitHub邮箱"
git add -A
git commit -m "0.1.0: 初始化"
git remote add origin https://github.com/你的用户名/dsh-cn-think.git
git push -u origin main
```

**这台电脑上的三个坑：**

1. **Watt Toolkit 代理让 git 报 `SEC_E_NO_CREDENTIALS`**。git 默认用 Windows 的 schannel 做 TLS，过 Watt 的代理会失败。
2. **切 OpenSSL 后端又报证书不受信任**（`unable to get local issuer certificate`），因为 Watt 在中间人解密。
   - 直接解：push 命令里**临时**关掉校验，别写进配置：
     ```powershell
     git -c http.sslVerify=false push origin main
     ```
3. **沙箱权限**。在 DSH 的受限沙箱里跑 push 会报 `sh.exe: couldn't create signal pipe, Win32 error 5`（凭据助手起不来）。这条命令要用 `danger-full-access` 权限跑，也就是会弹一次审批。

另外：本机已装 Git Credential Manager 2.9.1，Windows 凭据管理器里存过 GitHub 凭据时 push 不会弹登录窗口；没存过会弹 GCM 窗口让你在浏览器授权。

## 四、发完后的收尾

1. README 顶部加两个链接（GitHub 仓库 + npm 页面），commit 后再 push 一次。
2. 注意：npm 页面上显示的自述文件是**发布那一刻打包的版本**，之后改 README 要等下一个版本才会同步。
3. `package.json` 里的 `repository` 字段建议在下一个版本补上：

```json
"repository": { "type": "git", "url": "git+https://github.com/你的用户名/dsh-cn-think.git" }
```

## 五、用 CUA 自动建 GitHub 仓库（可选）

用电脑操作插件（CUA）可以在浏览器里自动建仓库，实测可行的最小路径：

1. 用 `Ctrl+L` 聚焦地址栏，输入 `https://github.com/new` 回车。
2. 读无障碍树找到 `repository-name-input`，用 `setValue` 填仓库名。
3. 可见性默认就是 Public，不用动。
4. 找到"创建仓库"按钮，用 `invoke` 点击（不需要抢前台焦点）。
5. 等待页面跳转到 `https://github.com/<用户名>/<仓库名>` 即成功。

注意：网页的"上传文件"只支持拖拽文件夹才保留目录结构，用文件选择框选文件会全部平铺到根目录，**所以推代码还是走 git 命令行更稳**。
