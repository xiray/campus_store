"use client";

import { useEffect, useState } from "react";
import Modal from "@/components/Modal";
import { Avatar, RepBadge, Spinner } from "@/components/Bits";
import { api } from "@/lib/client";
import type { ReputationDTO } from "@/lib/types";

export default function LeaderboardModal({
  currentUserId,
  onClose,
  onOpenRules,
}: {
  currentUserId?: number;
  onClose: () => void;
  onOpenRules?: () => void;
}) {
  const [list, setList] = useState<ReputationDTO[] | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    api<{ leaderboard: ReputationDTO[] }>("/api/leaderboard")
      .then((res) => setList(res.leaderboard))
      .catch((err) => setError(err instanceof Error ? err.message : "加载失败"));
  }, []);

  const medals = ["🥇", "🥈", "🥉"];

  return (
    <Modal
      title="信誉排行榜"
      subtitle="信誉分实时计算：成交与评价决定排名，刷发布数量没有用"
      onClose={onClose}
      footer={
        onOpenRules ? (
          <button className="btn btn-outline btn-sm" onClick={onOpenRules}>
            查看信誉分规则
          </button>
        ) : undefined
      }
    >
      {error && <div className="warn-box">{error}</div>}
      {!list && !error && <Spinner text="正在计算信誉分…" />}
      {list && (
        <>
          {list.length === 0 && <div className="tiny">暂时还没有数据</div>}
          {list.map((rep, index) => (
            <div
              key={rep.id}
              className={`leader-row ${rep.id === currentUserId ? "me" : ""}`}
            >
              <span className={`rank ${index < 3 ? "top" : ""}`}>
                {index < 3 ? medals[index] : index + 1}
              </span>
              <Avatar name={rep.username} size={34} />
              <div>
                <div className="leader-name">
                  {rep.username}
                  {rep.id === currentUserId && <span className="tiny">（我）</span>}
                </div>
                <div className="leader-sub">
                  {rep.className || "未填写班级"} · 卖出 {rep.stats.sold} · 好评 {rep.stats.smiles} · 差评{" "}
                  {rep.stats.frowns}
                </div>
              </div>
              <span className="leader-score">{rep.score}</span>
              <RepBadge rep={rep} showScore={false} />
            </div>
          ))}
        </>
      )}
    </Modal>
  );
}
