import { orderStatusLabels, type OrderStatus } from "@/modules/orders/rules";
import { Badge, type BadgeTone } from "@/ui/badge";

const tones: Record<OrderStatus, BadgeTone> = {
  pending: "warning",
  confirmed: "brand",
  completed: "neutral",
  declined: "danger",
  cancelled: "neutral",
};

/** An order's status, the same on the order page, Purchases and the orders inbox. */
export function OrderStatusBadge({ status }: { status: OrderStatus }) {
  return <Badge tone={tones[status]}>{orderStatusLabels[status]}</Badge>;
}
