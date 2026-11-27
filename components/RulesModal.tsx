"use client";

import Modal from "@/components/Modal";
import { REPUTATION_RULES } from "@/lib/reputation";

export default function RulesModal({ onClose }: { onClose: () => void }) {
  const r = REPUTATION_RULES;
  const rows = [
    { action: "基础分", value: `${r.base}`, note: "每位同学注册后即为良好起点" },
    { action: "发布商品", value: `每件 +${r.listingPerItem}`, note: `最多累计 +${r.listingCap}（前 ${r.listingCap / r.listingPerItem} 件有效）` },
    { action: "卖出成交", value: `每笔 +${r.sold}`, note: "卖家侧，已同意且完成交割" },
    { action: "买入成交", value: `每笔 +${r.bought}`, note: "买家侧，申请被同意即计入" },
    { action: "收到笑脸", value: `每个 +${r.smile}`, note: "每位同学对同一人只能评价一次" },
    { action: "收到哭脸", value: `每个 ${r.frown}`, note: "差评权重高于好评，交易请守约" },
  ];

  return (
    <Modal
      title="信誉分规则（已调整）"
      subtitle="总分区间 0–200，实时计算，不单独存表"
      onClose={onClose}
    >
      <div className="warn-box" style={{ marginBottom: 16 }}>
        <b>为什么调整？</b> 原规则“每发布一件 +5”可以靠刷商品无限涨分，且差评与好评同为 ±2，
        违约几乎没有成本。新版改为 <b>总量封顶 + 成交导向 + 差评加权</b>：发布分最多 +10，
        主要分数来自真实成交与评价，收到差评 −5，比好评 +3 更重。
      </div>

      <div className="table-wrap" style={{ maxHeight: "none" }}>
        <table className="table">
          <thead>
            <tr>
              <th>行为</th>
              <th>分值</th>
              <th>说明</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.action}>
                <td className="strong">{row.action}</td>
                <td className="strong">{row.value}</td>
                <td>{row.note}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="divider" />
      <div className="tiny" style={{ marginBottom: 8 }}>等级徽章</div>
      <div className="pill-row">
        <span className="rep-badge gold">👑 金牌 ≥95</span>
        <span className="rep-badge excellent">🌟 优秀 80–94</span>
        <span className="rep-badge good">🌱 良好 65–79</span>
        <span className="rep-badge normal">⚪ 普通 &lt;65</span>
      </div>

      <div className="divider" />
      <div className="step-list">
        <div className="step-item">
          <span className="step-num">1</span>
          分数 = 60 + min(10, 发布数 × 2) + 卖出笔数 × 8 + 买入笔数 × 4 + 笑脸 × 3 − 哭脸 × 5，最终限制在 0–200。
        </div>
        <div className="step-item">
          <span className="step-num">2</span>
          同一对同学之间只能评价一次，可以给笑脸或哭脸，不能修改、不能撤销、不能评价自己。
        </div>
        <div className="step-item">
          <span className="step-num">3</span>
          删除商品不会扣分，也不会因为重新发布而重复加分，避免刷分。
        </div>
      </div>
    </Modal>
  );
}
