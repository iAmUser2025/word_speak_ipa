# 单词卡 · iOS 原生壳（Capacitor）

把 `word_speak_web` 这套离线网页，打包成 iOS App。核心增量：**朗读走 iOS 原生 `AVSpeechSynthesizer`**，绕开网页 WebKit 只暴露少数语音的限制，还能无视静音开关发声，并优先使用你下载的增强/优质语音。

产物是 **unsigned IPA**，用 LiveContainer 装（LiveContainer 会用你 SideStore 的证书重签）。

---

## 目录

- `www/` — 网页资源（由 `output/word_speak_web` 拷来，`index.html` 是入口）
- `capacitor.config.json` — appId `com.haqiren.wordspeak`，webDir `www`
- `ios/App/` — Xcode 工程（已生成）
  - `App/AppDelegate.swift` — 含原生语音插件 `NativeTTSPlugin` + 自定义 `AppViewController`
  - `App/Base.lproj/Main.storyboard` — 启动 VC 已改指向 `AppViewController`
- `.github/workflows/build-ios.yml` — 在 GitHub 的免费 macOS 机器上编译出 ipa
- `package.json` — Capacitor 6 依赖

## 网页里怎么用原生语音

`www/cards.js` 里 `speakSys()` 会先检测 `window.Capacitor.Plugins.NativeTTS`：
- 有（在 App 内）→ 调原生朗读，结束回调驱动连读；语音下拉用原生返回的全量系统语音。
- 没有（在普通浏览器）→ 回退到原来的 `speechSynthesis`，行为不变。

原生参数：`rate` 网页 1.0 = 正常；`voiceId` 传原生语音 identifier（下拉里选的就是）；不指定则自动挑该语言里质量最高的语音（premium > enhanced > default）。

## 出 IPA（GitHub Actions，免费，不用买 Mac）

1. 在 GitHub 建一个**空仓库**（public 或 private 都行）。
2. 本机在本目录执行（把 `<你的仓库地址>` 换成你的）：
   ```bash
   git remote add origin <你的仓库地址>
   git branch -M main
   git push -u origin main
   ```
3. 推到 GitHub 后，进仓库 **Actions** 页，选 `Build iOS IPA (unsigned)`，等它跑完（约 5–10 分钟）。
4. 进这次运行，页面底部 **Artifacts** 下载 `WordSpeak-unsigned-ipa`（一个 zip，里面有 `WordSpeak-unsigned.ipa`）。

## 装到 iPhone（LiveContainer）

1. 把 `WordSpeak-unsigned.ipa` 传到手机「文件」App（微信文件传输助手 / iCloud 都行）。
2. 打开 LiveContainer → 右上角 **+** → 通过 IPA 文件安装 → 选它。
3. 首次启动允许「本地网络/通知」等权限；点卡片能读单词、点例句读整句即成功。

## 语音变好（可选）

iOS 设置 → 辅助功能 → 朗读内容 → 声音 → 英文/中文 → 下载一个「增强/优质(Enhanced/Premium)」语音。App 会自动优先用质量最高的那个；也可在 App 设置里的「英文语音/中文语音」下拉手动指定。

## 本地开发

```bash
npm install
npx cap sync ios      # 拷贝 www 到 ios/App/App/public 并 pod install（需 macOS 才能 pod）
npx cap open ios      # 仅 macOS，打开 Xcode
```

Windows 上只能生成工程和改代码，编译必须靠 macOS（本机 / 云 Mac / GitHub Actions）。

## 常见问题

- **白屏**：多半是 `www/index.html` 缺东西；`npx cap copy ios` 重拷一遍。
- **没声音**：确认 iOS 设置里没把这个 App 的媒体静音；原生已设 `.playback` 会话，理论上无视静音键。
- **编译报签名错**：本工程故意关签名出 unsigned，装的时候由 LiveContainer 重签；不要在 CI 里配证书。
