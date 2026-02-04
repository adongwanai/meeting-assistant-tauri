# 本地会议助手 - Tauri 版本

基于 Tauri + SQLite + React 的本地会议助手桌面应用。

## 功能特性

- 🎙️ 智能录音 - 支持暂停和继续，实时波形显示
- 📝 离线转录 - 调用本地 ASR 模型进行语音识别
- 🤖 AI 智能总结 - 自动生成会议摘要、提取关键要点
- 👥 说话人管理 - 自动识别并管理不同说话人
- 🔍 全文搜索 - 快速搜索所有会议内容
- 📌 行动项追踪 - 管理会议待办事项
- 📑 会议模板 - 预设会议结构和标签

## 技术架构

### 后端 (Rust)
- **Tauri 2.0** - 桌面应用框架
- **SQLite** - 本地数据存储
- **Tokio** - 异步运行时
- **Reqwest** - HTTP 客户端

### ASR/LLM 服务抽象层
- **Whisper.cpp** - ASR 服务
- **Faster-Whisper** - ASR 服务
- **Ollama** - LLM 服务
- **LM Studio** - LLM 服务
- **OpenAI Compatible** - 通用 LLM 服务

### 前端 (React + TypeScript)
- **React 18** - UI 框架
- **TypeScript** - 类型安全
- **TailwindCSS** - 样式框架
- **React Router** - 路由管理
- **Zustand** - 状态管理

## 开发指南

### 安装依赖

\`\`\`bash
npm install
\`\`\`

### 开发模式

\`\`\`bash
npm run tauri:dev
\`\`\`

### 构建应用

\`\`\`bash
npm run tauri:build
\`\`\`

### 代码检查

\`\`\`bash
npm run lint
npm run format
\`\`\`

## 项目结构

\`\`\`
meeting-assistant-tauri/
├── src/                    # 前端源码
│   ├── pages/             # 页面组件
│   ├── components/        # 公共组件
│   ├── hooks/             # 自定义 Hooks
│   ├── store/             # 状态管理
│   ├── utils/             # 工具函数
│   └── types/             # TypeScript 类型
├── src-tauri/             # Rust 后端
│   ├── src/
│   │   ├── database/      # 数据库模块
│   │   ├── services/      # 服务抽象层
│   │   ├── models/        # 数据模型
│   │   └── utils/         # 工具函数
│   ├── Cargo.toml         # Rust 依赖配置
│   └── tauri.conf.json    # Tauri 配置
└── package.json           # Node.js 依赖配置
\`\`\`

## 数据库设计

- `meetings` - 会议记录
- `recordings` - 录音元数据
- `action_items` - 行动项
- `tags` - 标签
- `templates` - 会议模板
- `tasks` - 任务队列（持久化/断点续传）
- `settings` - 系统设置

## 服务发现

应用启动时会自动扫描以下端口：

- **11434** - Ollama (LLM)
- **1234** - LM Studio (LLM)
- **8080** - LocalAI (LLM)
- **8000** - vLLM/FastChat (LLM)
- **7860** - Text Generation WebUI (LLM)
- **5000** - Whisper.cpp (ASR)
- **5001** - Faster-Whisper (ASR)

## 许可证

MIT
