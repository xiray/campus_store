export type RepLevelDTO = { key: string; label: string; tone: string; icon: string };

export type UserDTO = {
  id: number;
  username: string;
  className: string;
  createdAt: string;
};

export type ReputationDTO = {
  id: number;
  username: string;
  className: string;
  createdAt: string;
  score: number;
  level: RepLevelDTO;
  stats: {
    listed: number;
    sold: number;
    bought: number;
    smiles: number;
    frowns: number;
  };
};

export type ProductDTO = {
  id: number;
  title: string;
  category: string;
  price: number;
  quantity: number;
  contact: string;
  condition: number;
  description: string;
  imagePath: string | null;
  status: "on_sale" | "sold";
  createdAt: string;
  updatedAt: string;
  seller: ReputationDTO;
  commentCount?: number;
  pendingCount?: number;
};

export type CommentDTO = {
  id: number;
  content: string;
  createdAt: string;
  user: { id: number; username: string; className: string };
};

export type ChatMessageDTO = {
  id: number;
  content: string;
  kind: "chat" | "system";
  createdAt: string;
  user: { id: number; username: string } | null;
};

export type OrderDTO = {
  id: number;
  productId: number;
  quantity: number;
  deductQuantity: number | null;
  contact: string;
  message: string;
  status: "pending" | "approved" | "rejected";
  pickupCode: string | null;
  buyerViewed: number;
  buyerSeenAt: string | null;
  sellerSeenAt: string | null;
  createdAt: string;
  updatedAt: string;
  product: {
    id: number;
    title: string;
    category: string;
    price: number;
    quantity: number;
    status: string;
    imagePath: string | null;
    deleted: boolean;
  };
  buyer: ReputationDTO;
  seller: ReputationDTO;
  unread: number;
};

export type StatsDTO = {
  myBuys: number;
  mySales: number;
  myApplications: number;
  myCarbon: number;
  totalCarbon: number;
  badges: {
    applications: number;
    purchases: number;
    products: number;
    sold: number;
    favorites: number;
  };
};

export type SiteStatsDTO = {
  users: number;
  products: number;
  onSale: number;
  deals: number;
};

export type MonitorStatusDTO = {
  serverTime: string;
  latest: {
    at: string;
    ok: boolean;
    latencyMs: number;
    counts: {
      products: number;
      pending: number;
      approved: number;
      rejected: number;
      comments: number;
      users: number;
    };
    error?: string;
  };
  history: Array<{
    at: string;
    ok: boolean;
    latencyMs: number;
    counts?: {
      products: number;
      pending: number;
      approved: number;
      rejected: number;
      comments: number;
      users: number;
    };
    error?: string;
  }>;
  totalChecks: number;
  onlineRate: number;
  avgLatency: number;
  deepseek: {
    configured: boolean;
    baseUrl: string;
    model: string;
    keyMasked: string;
  };
};
