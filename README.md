# AI 职场力测评

用六轮简体中文对话，评估一个人如何在中国大陆职场使用 AI。访谈从实做案例开始，覆盖查核、复用、委派、工作流、服务运营与质量改进。报告显示所达到的等级、回答证据、下一等级缺少的证据和一项练习。

## 线上演示

打开 [GitHub Pages](https://shoung.github.io/redorca-ai-work-assessment/) 完成六轮演示，或直接查看 [L3 报告示例](https://shoung.github.io/redorca-ai-work-assessment/#report-example)。GitHub Pages 版在浏览器内用规则生成结果，回答保存在当前标签页的会话中。使用模型追问和评审时，可按下方说明启动 Node 服务。

## 本地体验

需要 Node.js 22 或更新版本。项目没有第三方运行依赖。

```powershell
npm start
```

打开 [本地测评](http://127.0.0.1:3000/)。点击「开始测评」回答自己的经历，或点击「体验示例访谈」逐轮填入电商周报案例。该示例会得到 L3 任务委派。没有模型配置时，界面显示「本地演示」，用关键词规则跑通访谈和报告。

[查看 L3 模拟报告](http://127.0.0.1:3000/#report-example) 可直接浏览电商运营周报案例的判级依据、下一等级和练习建议。示例和实际测评共用报告版式。

界面参考 [苏州赤虎鲸官网](https://www.redorcasz.com/) 的红黑标志，并在项目内保存官网标志与网站图标。设计流程参考 [Google Gemini 的前端设计技能](https://github.com/google-gemini/demolab/tree/main/skills/gemini-frontend-design)。

```powershell
npm test
```

本地构建 Pages 文件可运行 `npm run build:pages`。GitHub Actions 会在 `main` 更新后执行测试，再发布 `dist/pages`。

## 启用 AI 测评

复制 `.env.example` 为项目根目录的 `.env`，填入服务商密钥、接口根地址和模型名称，然后重启。模型须支持 Chat Completions 和 `response_format: {"type":"json_object"}`。

| 变量 | 用途 |
| --- | --- |
| `AI_API_KEY` | 服务商提供的密钥，仅由 Node 服务读取 |
| `AI_BASE_URL` | HTTPS API 根地址，程序会追加 `/chat/completions` |
| `AI_MODEL` | 服务商控制台显示的模型标识 |
| `HOST`、`PORT` | 监听地址与端口，默认 `127.0.0.1:3000` |

- 中国大陆网页可以接入境内服务，例如阿里云百炼北京地域的 OpenAI 兼容接口。以业务空间控制台提供的根地址和支持 JSON 模式的模型为准。题目中的豆包、WorkBuddy、WPS AI、飞书等是用户可描述的工作工具，与网页后台的模型服务分别配置。[阿里云百炼接口文档](https://help.aliyun.com/zh/model-studio/qwen-api-via-openai-chat-completions)
- 可接入 DeepSeek 官方 API。接口根地址填 `https://api.deepseek.com`，模型可填 `deepseek-flash`。[DeepSeek API 快速入门](https://api-docs.deepseek.com/)
- 在 OpenAI 支持的地区，根地址可设置为 `https://api.openai.com/v1`，模型填写对应 API 项目可用的 GPT 模型。中国大陆未列入 OpenAI 服务的支持地区。[OpenAI API 快速入门](https://developers.openai.com/api/docs/quickstart)、[OpenAI 支持地区](https://help.openai.com/en/articles/7947663-chatgpt-and-openai-api-supported-countries-and-territories)

访谈模式会把回答交给配置的模型服务进行追问与判级取证。浏览器只在当前标签页存会话号，服务在内存中暂存访谈，重启服务或会话过期后需重新开始。首版以本地试用为目标，公开运行时需配置访问限制、用量管理与适合部署环境的数据处理。

## ChatGPT 与判准

- [独立 ChatGPT 机器人配置](docs/chatgpt-bot.md) 包含机器人名称、开场语、说明与完整访谈指令。网页已经包含可配置的聊天机器人。
- [研究来源、六级框架与实作计划](docs/implementation-plan.md) 说明在地化的题例、证据及技术设计。
