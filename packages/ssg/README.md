# @tnotesjs/ssg

TNotes 知识库的静态站点生成器。

自由绘图将与 Desk 共用 `@tnotesjs/ui` 的 Excalidraw 组件，数据源是 `assets/*.excalidraw`。在组件落地前，构建不要丢弃这些文件，也不要用派生 SVG 覆盖它们。`copyAssets` 递归原样复制整个 `assets/`，不要把 journal、回收区或缩略图缓存放进该目录。

```ts
import { defineConfig } from '@tnotesjs/ssg'

export default defineConfig({
  base: '/my-kb/',
  title: 'my-kb'
})
```

```sh
tnotes-ssg build
tnotes-ssg dev
tnotes-ssg preview
```

笔记正文里的 `{{` / `}}` 会被编码，不当 Vue 插值。交互值放进 `.vue` 或组件 prop。

侧栏默认延迟渲染：首页仍输出完整目录，其它页面的静态 HTML 只保留指向首页的「查看完整笔记目录」，页面挂载后再显示可交互目录。要让每一页都继续输出完整目录，在 `tnotes.json` 里写 `"sidebar": "always"`。
