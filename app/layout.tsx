import type { Metadata, Viewport } from "next";
import GlobalFX from "@/components/GlobalFX";
import "./globals.css";

export const metadata: Metadata = {
  title: "校园旧物回收市场 · Campus Reuse",
  description:
    "面向校内的闲置交易平台：发布闲置、申请购买、卖家审批、留言私聊、信誉分与碳减排统计，配实时监控面板。",
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f4f7f9" },
    { media: "(prefers-color-scheme: dark)", color: "#070b15" },
  ],
};

const themeScript = `(function(){try{var t=localStorage.getItem('campus-theme');if(t!=='light'&&t!=='dark'){t=window.matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light';}document.documentElement.dataset.theme=t;}catch(e){document.documentElement.dataset.theme='light';}})();`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="zh-CN" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body>
        <GlobalFX />
        {children}
      </body>
    </html>
  );
}
