const STAGES = [
  "PLACED",
  "ACCEPTED",
  "PREPARING",
  "READY",
  "OUT_FOR_DELIVERY",
  "DELIVERED",
];

export function startOrderSimulator(OrderModel) {
  setInterval(async () => {
    try {
      const active = await OrderModel.find({
        status: { $in: ["PLACED", "ACCEPTED", "PREPARING", "READY", "OUT_FOR_DELIVERY"] },
      }).limit(50);

      for (const order of active) {
        const idx = STAGES.indexOf(String(order.status || "").toUpperCase());
        if (idx >= 0 && idx < STAGES.length - 1) {
          order.status = STAGES[idx + 1];
          order.etaMinutes = Math.max(0, Number(order.etaMinutes || 28) - 5);
          await order.save();
        }
      }
    } catch (e) {
      console.error("Simulator tick error:", e.message);
    }
  }, 15000);
}
