"use client";

import { useCallback, useEffect, useState } from "react";
import { Avatar } from "@/components/Bits";
import { useToast } from "@/components/Toast";
import { api, postJSON } from "@/lib/client";
import { shortTime } from "@/lib/format";
import type { ChatMessageDTO } from "@/lib/types";

export default function ChatBox({
  orderId,
  currentUserId,
  onSent,
}: {
  orderId: number;
  currentUserId: number;
  onSent?: () => void;
}) {
  const toast = useToast();
  const [messages, setMessages] = useState<ChatMessageDTO[] | null>(null);
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await api<{ messages: ChatMessageDTO[] }>(`/api/orders/${orderId}`);
      setMessages(res.messages);
    } catch {
      setMessages([]);
    }
  }, [orderId]);

  useEffect(() => {
    load();
  }, [load]);

  const send = async () => {
    const content = text.trim();
    if (!content) return;
    setSending(true);
    try {
      await postJSON(`/api/orders/${orderId}/messages`, { content });
      setText("");
      await load();
      onSent?.();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "发送失败");
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="chat">
      <div className="chat-list">
        {messages === null ? (
          <div className="tiny" style={{ textAlign: "center" }}>加载对话…</div>
        ) : messages.length === 0 ? (
          <div className="tiny" style={{ textAlign: "center" }}>还没有消息，打个招呼吧～</div>
        ) : (
          messages.map((message) =>
            message.kind === "system" ? (
              <div key={message.id} className="system-msg">
                {message.content}
              </div>
            ) : (
              <div
                key={message.id}
                className={`bubble-row ${message.user?.id === currentUserId ? "me" : ""}`}
              >
                {message.user?.id !== currentUserId && (
                  <Avatar name={message.user?.username ?? "?"} size={24} />
                )}
                <div>
                  <div className="bubble">{message.content}</div>
                  <div className="bubble-time">
                    {message.user?.username} · {shortTime(message.createdAt)}
                  </div>
                </div>
              </div>
            ),
          )
        )}
      </div>
      <div className="chat-input">
        <input
          className="input"
          value={text}
          maxLength={300}
          placeholder="发消息协商交接时间、地点…"
          onChange={(event) => setText(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey) {
              event.preventDefault();
              send();
            }
          }}
        />
        <button className="btn btn-primary btn-sm" onClick={send} disabled={sending || !text.trim()}>
          发送
        </button>
      </div>
    </div>
  );
}
