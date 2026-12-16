export interface Product {
  id: string; sku: string; name: string; category: string; description: string;
  price_cents: number; cost_cents: number; stock: number; min_stock: number;
  active: number; image_key: string | null;
}

export interface Sale {
  id: string; status: 'completed' | 'cancelled'; payment_method: string;
  total_cents: number; actor: string; created_at: string; cancellation_reason: string | null;
}

export interface Dashboard {
  revenue_cents: number; sales_count: number; average_cents: number;
  products_count: number; low_stock_count: number; period: string;
  recent_sales: Sale[]; low_stock: Product[];
}
