import { useCallback, useEffect, useState } from "react";
import { base44 } from "@/api/base44Client";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { CreditCard, Loader2, Save } from "lucide-react";
import { toast } from "sonner";

const CYCLE_LABELS = { weekly: "周结（7 天）", monthly: "月结（月初）" };

const STATUS_META = {
  unpaid: { label: "待还", className: "bg-amber-100 text-amber-700" },
  overdue: { label: "逾期", className: "bg-red-100 text-red-700" },
  pending_confirm: { label: "待确认", className: "bg-blue-100 text-blue-700" },
  paid: { label: "已还", className: "bg-green-100 text-green-700" },
  cancelled: { label: "已取消", className: "bg-gray-100 text-gray-500" },
};

const TYPE_LABELS = {
  shipping_fee: "运费",
  transit_fee: "中转补运费",
  order_amount: "货款",
  other: "其他",
};

function formatJpy(value) {
  return `¥${Number(value || 0).toLocaleString()} JPY`;
}

function formatDate(value) {
  if (!value) return "-";
  const date = new Date(String(value).replace(" ", "T"));
  if (Number.isNaN(date.getTime())) return "-";
  return date.toLocaleString("zh-CN", { hour12: false });
}

/**
 * 记账账单：按用户在 AdminUsers 里查看账单 / 设置额度。
 * 这里展示的是「谁在哪个订单/池子上用记账付了多少钱」，不是额度申请。
 */
export default function CreditBillModal({ user, onClose }) {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [summary, setSummary] = useState(null);
  const [bills, setBills] = useState([]);
  const [form, setForm] = useState({
    enabled: false,
    limit: "",
    balance: "",
    cycle: "monthly",
  });

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await base44.functions.invoke("credit/bill/list", { user_id: Number(user.id) });
      const data = res?.data || {};
      setSummary(data.summary || null);
      setBills(data.bills || []);
      setForm({
        enabled: !!data.summary?.credit_enabled,
        limit: data.summary?.credit_limit_jpy != null ? String(data.summary.credit_limit_jpy) : "",
        balance: data.summary?.credit_balance_jpy != null ? String(data.summary.credit_balance_jpy) : "",
        cycle: data.summary?.credit_cycle || "monthly",
        settlementDay: data.summary?.credit_settlement_day != null ? String(data.summary.credit_settlement_day) : "1",
      });
    } catch (error) {
      toast.error(error?.response?.data?.message || error?.message || "加载记账账单失败");
    } finally {
      setLoading(false);
    }
  }, [user.id]);

  useEffect(() => {
    load();
  }, [load]);

  const handleConfirmBill = async (bill) => {
    try {
      await base44.functions.invoke("credit/bill/confirm", { bill_id: bill.id });
      toast.success("已确认到账，额度已恢复");
      await load();
    } catch (error) {
      toast.error(error?.response?.data?.message || error?.message || "确认失败");
    }
  };

  const handleRejectBill = async (bill) => {
    try {
      await base44.functions.invoke("credit/bill/reject", { bill_id: bill.id });
      toast.success("已驳回，账单退回待还");
      await load();
    } catch (error) {
      toast.error(error?.response?.data?.message || error?.message || "驳回失败");
    }
  };

  // 有未结清账单时不允许关闭记账（后端也会拦），前端先禁掉开关并提示
  const openBillCount = Number(summary?.unpaid_count || 0) + Number(summary?.pending_count || 0);
  const cannotDisable = form.enabled && openBillCount > 0;

  const handleSave = async () => {
    setSaving(true);
    try {
      const res = await base44.functions.invoke("credit/saveCredit", {
        user_id: Number(user.id),
        credit_enabled: form.enabled,
        credit_limit_jpy: Number(form.limit || 0),
        credit_balance_jpy: Number(form.balance || 0),
        credit_cycle: form.cycle,
        credit_settlement_day: form.cycle === "monthly" ? Number(form.settlementDay || 1) : null,
      });
      setSummary(res?.data || summary);
      toast.success("记账设置已保存");
    } catch (error) {
      toast.error(error?.response?.data?.message || error?.message || "保存失败");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-4" onMouseDown={onClose}>
      <div
        className="bg-white rounded-xl shadow-xl w-full max-w-3xl max-h-[90vh] overflow-y-auto"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="sticky top-0 bg-white border-b flex items-center justify-between p-4">
          <div className="flex items-center gap-2">
            <CreditCard className="w-4 h-4 text-indigo-600" />
            <h3 className="font-semibold text-gray-900">记账账单</h3>
            <span className="text-xs text-gray-400">
              {user.full_name || user.user_email} · {user.user_email}
            </span>
          </div>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-600">✕</button>
        </div>

        {loading ? (
          <div className="py-16 flex items-center justify-center text-gray-400 text-sm">
            <Loader2 className="w-4 h-4 mr-2 animate-spin" /> 加载中...
          </div>
        ) : (
          <div className="p-4 space-y-4">
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              <div className="rounded-lg border p-3">
                <p className="text-xs text-gray-400">记账额度</p>
                <p className="text-sm font-semibold mt-1">{formatJpy(summary?.credit_limit_jpy)}</p>
              </div>
              <div className="rounded-lg border p-3">
                <p className="text-xs text-gray-400">可用额度</p>
                <p className="text-sm font-semibold mt-1 text-green-600">{formatJpy(summary?.credit_balance_jpy)}</p>
              </div>
              <div className="rounded-lg border p-3">
                <p className="text-xs text-gray-400">待还合计</p>
                <p className="text-sm font-semibold mt-1 text-amber-600">{formatJpy(summary?.unpaid_amount_jpy)}</p>
              </div>
              <div className="rounded-lg border p-3">
                <p className="text-xs text-gray-400">逾期合计</p>
                <p className="text-sm font-semibold mt-1 text-red-600">{formatJpy(summary?.overdue_amount_jpy)}</p>
              </div>
            </div>

            <div className="rounded-lg border p-3 space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-sm font-medium text-gray-800">开启记账</p>
                  <p className="text-xs text-gray-400">开启后用户付款时可以选择「记账」，账单计入本页</p>
                </div>
                <Switch
                  checked={form.enabled}
                  disabled={cannotDisable}
                  onCheckedChange={(checked) => setForm((prev) => ({ ...prev, enabled: checked }))}
                />
              </div>
              {cannotDisable && (
                <p className="text-xs text-amber-600">
                  还有 {openBillCount} 笔未结清账单，结清后才能关闭记账。
                </p>
              )}
              {form.enabled && (
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <div>
                  <Label className="text-xs text-gray-500">记账额度（JPY）</Label>
                  <Input
                    type="number"
                    className="mt-1 h-8 text-sm"
                    value={form.limit}
                    onChange={(e) => setForm((prev) => ({ ...prev, limit: e.target.value }))}
                  />
                </div>
                <div>
                  <Label className="text-xs text-gray-500">可用额度（JPY）</Label>
                  <Input
                    type="number"
                    className="mt-1 h-8 text-sm"
                    value={form.balance}
                    onChange={(e) => setForm((prev) => ({ ...prev, balance: e.target.value }))}
                  />
                </div>
                <div>
                  <Label className="text-xs text-gray-500">记账周期</Label>
                  <Select value={form.cycle} onValueChange={(value) => setForm((prev) => ({ ...prev, cycle: value }))}>
                    <SelectTrigger className="mt-1 h-8 text-sm">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="weekly">{CYCLE_LABELS.weekly}</SelectItem>
                      <SelectItem value="monthly">{CYCLE_LABELS.monthly}</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                {form.cycle === "monthly" && (
                  <div>
                    <Label className="text-xs text-gray-500">每月结清日</Label>
                    <Select
                      value={form.settlementDay}
                      onValueChange={(value) => setForm((prev) => ({ ...prev, settlementDay: value }))}
                    >
                      <SelectTrigger className="mt-1 h-8 text-sm">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {Array.from({ length: 28 }, (_, index) => index + 1).map((day) => (
                          <SelectItem key={day} value={String(day)}>
                            每月 {day} 日
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <p className="mt-1 text-[11px] text-gray-400">到该日仍未结清上月账单即算逾期</p>
                  </div>
                )}
              </div>
              )}
              <div className="flex justify-end">
                <Button size="sm" onClick={handleSave} disabled={saving} className="h-8 text-xs">
                  {saving ? <Loader2 className="w-3.5 h-3.5 mr-1 animate-spin" /> : <Save className="w-3.5 h-3.5 mr-1" />}
                  保存记账设置
                </Button>
              </div>
            </div>

            <div className="rounded-lg border overflow-hidden">
              <div className="px-3 py-2 bg-gray-50 border-b flex items-center justify-between">
                <p className="text-xs font-medium text-gray-600">账单记录</p>
                <p className="text-xs text-gray-400">
                  待还 {summary?.unpaid_count || 0} 笔 · 待确认 {summary?.pending_count || 0} 笔 · 最近应还{" "}
                  {formatDate(summary?.next_due_at)}
                </p>
              </div>
              {bills.length === 0 ? (
                <p className="py-10 text-center text-xs text-gray-400">暂无账单</p>
              ) : (
                <div className="divide-y divide-gray-100">
                  {bills.map((bill) => {
                    const status = STATUS_META[bill.status] || { label: bill.status, className: "bg-gray-100 text-gray-600" };
                    return (
                      <div key={bill.id} className="px-3 py-2.5 flex items-center justify-between gap-3 text-xs">
                        <div className="min-w-0">
                          <p className="text-gray-700 font-medium truncate">
                            {TYPE_LABELS[bill.billing_type] || bill.billing_type || "账单"}
                            {bill.order_id ? ` · 订单 #${bill.order_id}` : bill.pool_id ? ` · 池 #${bill.pool_id}` : ""}
                          </p>
                          <p className="text-gray-400 mt-0.5">
                            记账 {formatDate(bill.created_at)} · 应还 {formatDate(bill.due_at)}
                            {bill.paid_at ? ` · 已还 ${formatDate(bill.paid_at)}` : ""}
                          </p>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          {bill.payment_proof_url && (
                            <a
                              href={bill.payment_proof_url}
                              target="_blank"
                              rel="noreferrer"
                              className="text-[11px] text-blue-600 hover:underline"
                            >
                              凭证
                            </a>
                          )}
                          <span className="font-medium text-gray-800">{formatJpy(bill.amount_jpy)}</span>
                          <Badge className={`text-[10px] ${status.className}`}>{status.label}</Badge>
                          {bill.status === "pending_confirm" && (
                            <div className="flex items-center gap-1">
                              <Button
                                size="sm"
                                className="h-6 px-2 text-[11px] bg-green-600 hover:bg-green-700"
                                onClick={() => handleConfirmBill(bill)}
                              >
                                确认到账
                              </Button>
                              <Button
                                size="sm"
                                variant="outline"
                                className="h-6 px-2 text-[11px] text-red-600 border-red-200 hover:bg-red-50"
                                onClick={() => handleRejectBill(bill)}
                              >
                                驳回
                              </Button>
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
