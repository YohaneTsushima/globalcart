/**
 * CreditRepaymentCard
 * 个人偏好页「账户信息」下方的记账还款卡片。
 * 只在「已开启记账且存在欠款（含待确认）」时出现：
 *  - 支付宝等自动支付方式：调用 alipay/bill/pay 生成收银台表单并弹窗支付；
 *  - 手动支付方式：上传转账凭证，账单进入「待确认」，由管理员在 AdminUsers 确认到账后恢复额度。
 */
import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { base44 } from "@/api/base44Client";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { CreditCard, Loader2, AlertTriangle, CheckCircle2, ChevronDown, ChevronRight } from "lucide-react";
import PaymentMethodSelector from "@/components/common/PaymentMethodSelector";
import ImageUploader from "@/components/common/ImageUploader";
import { openAlipayBlankPopup, openAlipayPopup } from "@/lib/alipayUtils";
import { toast } from "sonner";

const STATUS_META = {
  unpaid: { label: "待还", className: "bg-amber-100 text-amber-700" },
  overdue: { label: "逾期", className: "bg-red-100 text-red-700" },
  pending_confirm: { label: "待确认", className: "bg-blue-100 text-blue-700" },
  paid: { label: "已还", className: "bg-green-100 text-green-700" },
  cancelled: { label: "已取消", className: "bg-gray-100 text-gray-500" },
};

const TYPE_LABELS = {
  order_amount: "货款",
  shipping_fee: "运费",
  transit_fee: "中转补运费",
  other: "其他",
};

function formatJpy(value) {
  return `¥${Number(value || 0).toLocaleString()} JPY`;
}

function formatDate(value) {
  if (!value) return "-";
  const date = new Date(String(value).replace(" ", "T"));
  if (Number.isNaN(date.getTime())) return "-";
  return date.toLocaleDateString("zh-CN", { year: "numeric", month: "2-digit", day: "2-digit" });
}

export default function CreditRepaymentCard({ refreshKey = 0 }) {
  const [expanded, setExpanded] = useState(false);
  const [showPay, setShowPay] = useState(false);
  const [method, setMethod] = useState(null);
  const [methodList, setMethodList] = useState([]);
  const [proofUrl, setProofUrl] = useState("");
  const [uploading, setUploading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [paying, setPaying] = useState(false);
  // 支付宝回调是异步的：打开收银台后轮询一段时间，回调落库后卡片自动消失，不用手动刷新
  const [pollUntil, setPollUntil] = useState(0);

  const { data, isLoading, refetch } = useQuery({
    queryKey: ["credit-bills-mine", refreshKey],
    queryFn: async () => {
      const res = await base44.functions.invoke("credit/bill/mine", {});
      return res?.data || {};
    },
    staleTime: 60 * 1000,
  });

  useEffect(() => {
    if (!pollUntil) return undefined;
    const timer = setInterval(() => {
      if (Date.now() > pollUntil) {
        setPollUntil(0);
        return;
      }
      refetch();
    }, 4000);
    return () => clearInterval(timer);
  }, [pollUntil, refetch]);

  const summary = data?.summary;
  const bills = useMemo(() => data?.bills || [], [data]);
  const openBills = bills.filter((b) => b.status === "unpaid" || b.status === "overdue");
  const pendingBills = bills.filter((b) => b.status === "pending_confirm");

  const unpaidTotal = Number(summary?.unpaid_amount_jpy || 0);
  const overdueTotal = Number(summary?.overdue_amount_jpy || 0);
  const pendingTotal = Number(summary?.pending_amount_jpy || 0);
  const limit = Number(summary?.credit_limit_jpy || 0);
  const available = Number(summary?.available_jpy ?? summary?.credit_balance_jpy ?? 0);
  // 已提交待确认的还款也还没真正还上，欠款展示要把这部分算进去，避免看起来「一下还清了」
  const owedTotal = unpaidTotal + pendingTotal;

  // 汇率换算走后端：与支付宝实际应收金额同口径（市场汇率 + 平台增量 + 租户增量）
  const { data: quote } = useQuery({
    queryKey: ["credit-repay-quote", method?.id || null, unpaidTotal],
    queryFn: async () => {
      const res = await base44.functions.invoke("credit/bill/quote", {
        payment_method_id: method?.id || null,
      });
      return res?.data || null;
    },
    enabled: unpaidTotal > 0,
    staleTime: 5 * 60 * 1000,
  });
  const nextDue = useMemo(() => {
    const dates = bills
      .filter((b) => ["unpaid", "overdue", "pending_confirm"].includes(b.status))
      .map((b) => b.due_at)
      .filter(Boolean)
      .sort();
    return dates[0] || null;
  }, [bills]);

  if (isLoading || !summary?.credit_enabled) return null;
  if (unpaidTotal <= 0 && pendingTotal <= 0) return null;

  // PaymentMethodSelector 的 onChange 只回传 id/value/label，provider_key 要从原始列表里查
  const selectedConfig = methodList.find((m) => String(m.id) === String(method?.id)) || null;
  const isAutoMethod = !!selectedConfig?.provider_key;

  // 汇率换算展示：后端按「所选支付方式币种」返回应付外币金额
  const estimateCurrency = quote?.currency || null;
  const estimateRate = Number(quote?.rate || 0);
  const estimateAmount = quote?.payable_amount != null ? Number(quote.payable_amount) : null;

  const resetPayState = () => {
    setShowPay(false);
    setMethod(null);
    setProofUrl("");
  };

  const handleAlipayPay = async () => {
    if (!method) return;
    const win = openAlipayBlankPopup();
    setPaying(true);
    try {
      const res = await base44.functions.invoke("alipay/bill/pay", {
        payment_method_id: method.id,
      });
      const form = res?.data?.form;
      if (form && typeof form === "string") {
        openAlipayPopup(form, { targetWindow: win });
        toast.success("已打开支付宝收银台，支付成功后会自动到账，请稍候");
        resetPayState();
        refetch();
        // 支付成功后支付宝会异步回调，轮询 5 分钟等待账单变为已还
        setPollUntil(Date.now() + 5 * 60 * 1000);
      } else {
        if (win && !win.closed) win.close();
        toast.error(res?.msg || "创建支付宝订单失败");
      }
    } catch (error) {
      if (win && !win.closed) win.close();
      toast.error(error?.response?.data?.message || error?.message || "创建支付宝订单失败");
    } finally {
      setPaying(false);
    }
  };

  const handleProofChange = async (fileOrUrl) => {
    if (!fileOrUrl) return;
    if (typeof fileOrUrl === "string") {
      setProofUrl(fileOrUrl);
      return;
    }
    setUploading(true);
    try {
      const { file_url } = await base44.integrations.Core.UploadFile({ file: fileOrUrl, path: "proof" });
      setProofUrl(file_url);
    } catch {
      toast.error("凭证上传失败，请重试");
    } finally {
      setUploading(false);
    }
  };

  const handleManualSubmit = async () => {
    if (!method) {
      toast.error("请选择还款方式");
      return;
    }
    if (!proofUrl) {
      toast.error("请上传还款凭证");
      return;
    }
    setSubmitting(true);
    try {
      const res = await base44.functions.invoke("credit/bill/repay", {
        payment_method_id: method.id,
        payment_proof_url: proofUrl,
      });
      if (res?.code && res.code !== 0) {
        toast.error(res?.msg || "提交失败");
        return;
      }
      toast.success("还款凭证已提交，等待管理员确认到账");
      resetPayState();
      refetch();
    } catch (error) {
      toast.error(error?.response?.data?.message || error?.message || "提交失败");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Card className="border-gray-200">
      <CardHeader className="pb-3">
        <CardTitle className="text-sm font-semibold text-gray-700 flex items-center gap-2">
          <CreditCard className="w-4 h-4" />记账还款
          {overdueTotal > 0 && (
            <Badge className="text-[10px] bg-red-100 text-red-700">
              <AlertTriangle className="w-3 h-3 mr-1" />逾期
            </Badge>
          )}
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="bg-gradient-to-r from-blue-50 to-indigo-50 border border-blue-100 rounded-xl p-4 space-y-2">
          <div className="flex items-end justify-between">
            <div>
              <p className="text-xs text-blue-600 font-medium">当前欠款</p>
              <p className="text-2xl font-bold text-blue-800 mt-0.5">{formatJpy(owedTotal)}</p>
              {pendingTotal > 0 && (
                <p className="text-[11px] text-blue-500 mt-1">其中 {formatJpy(pendingTotal)} 待管理员确认</p>
              )}
              {estimateAmount != null && (
                <p className="text-[11px] text-blue-500 mt-1">
                  约等于 {estimateCurrency}{" "}
                  {estimateAmount.toLocaleString(undefined, {
                    minimumFractionDigits: 2,
                    maximumFractionDigits: 2,
                  })}
                  <span className="text-blue-400 ml-1">（1 JPY ≈ {estimateRate.toFixed(5)} {estimateCurrency}）</span>
                </p>
              )}
            </div>
            <div className="text-right text-xs space-y-1">
              <p className="text-blue-500">
                欠款上限 <span className="font-semibold text-blue-700">{formatJpy(limit)}</span>
              </p>
              <p className="text-blue-500">
                剩余可用 <span className="font-semibold text-blue-700">{formatJpy(available)}</span>
              </p>
            </div>
          </div>
          <div className="flex items-center justify-between text-xs pt-1 border-t border-blue-100">
            <span className="text-blue-500">
              最近应还
              <span className="font-medium text-blue-800 ml-1">{formatDate(nextDue || summary?.next_due_at)}</span>
            </span>
            {overdueTotal > 0 && <span className="text-red-600 font-medium">逾期 {formatJpy(overdueTotal)}</span>}
          </div>
        </div>

        {pendingTotal > 0 && (
          <div className="flex items-start gap-2 bg-blue-50 border border-blue-200 rounded-lg px-3 py-2.5 text-xs text-blue-700">
            <CheckCircle2 className="w-3.5 h-3.5 mt-0.5 flex-shrink-0" />
            有 {formatJpy(pendingTotal)} 还款已提交，等待管理员确认到账；确认后额度自动恢复。
          </div>
        )}

        {unpaidTotal > 0 && !showPay && (
          <Button className="w-full bg-blue-600 hover:bg-blue-700" onClick={() => setShowPay(true)}>
            <CreditCard className="w-4 h-4 mr-2" />立即还款 {formatJpy(unpaidTotal)}
          </Button>
        )}

        {unpaidTotal > 0 && showPay && (
          <div className="border border-blue-200 rounded-lg p-3 space-y-3 bg-blue-50/30">
            <div className="flex items-center justify-between">
              <p className="text-xs font-medium text-gray-700">选择还款方式</p>
              <div className="flex items-center gap-3">
                {method && (
                  <button
                    type="button"
                    className="text-xs text-blue-600 hover:text-blue-700"
                    onClick={() => {
                      setMethod(null);
                      setProofUrl("");
                    }}
                  >
                    重新选择
                  </button>
                )}
                <button type="button" className="text-xs text-gray-400 hover:text-gray-600" onClick={resetPayState}>
                  取消
                </button>
              </div>
            </div>
            <PaymentMethodSelector
              value={method?.id || ""}
              onMethodsLoaded={setMethodList}
              onChange={(m) => {
                // 再点一次已选中的方式即取消选择，方便切回其他支付方式
                if (String(method?.id || "") === String(m.id)) {
                  setMethod(null);
                  setProofUrl("");
                  return;
                }
                setMethod(m);
                setProofUrl("");
              }}
            />
            {method && (
              <div className="text-xs text-gray-500">
                本次还款 <span className="font-semibold text-gray-800">{formatJpy(unpaidTotal)}</span>
                {isAutoMethod && <span className="ml-1">（收银台金额按实时汇率换算，以实际支付为准）</span>}
              </div>
            )}
            {method && !isAutoMethod && (
              <>
                <ImageUploader
                  value={proofUrl}
                  onChange={handleProofChange}
                  onDelete={() => setProofUrl("")}
                  uploading={uploading}
                  label="上传还款凭证"
                  id="credit-repay-proof"
                />
                <Button className="w-full bg-blue-600 hover:bg-blue-700" disabled={submitting || uploading} onClick={handleManualSubmit}>
                  {submitting ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : null}
                  提交还款凭证
                </Button>
              </>
            )}
            {method && isAutoMethod && (
              <Button className="w-full bg-blue-600 hover:bg-blue-700" disabled={paying} onClick={handleAlipayPay}>
                {paying ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : null}
                前往支付宝还款
              </Button>
            )}
          </div>
        )}

        <div className="border-t border-gray-100 pt-2">
          <button
            type="button"
            className="w-full flex items-center justify-between text-xs text-gray-500 hover:text-gray-700"
            onClick={() => setExpanded((v) => !v)}
          >
            <span>账单明细（待还 {openBills.length} 笔 · 待确认 {pendingBills.length} 笔）</span>
            {expanded ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
          </button>
          {expanded && (
            <div className="mt-2 divide-y divide-gray-100">
              {[...openBills, ...pendingBills].length === 0 ? (
                <p className="py-4 text-center text-xs text-gray-400">暂无未结账单</p>
              ) : (
                [...openBills, ...pendingBills].map((bill) => {
                  const meta = STATUS_META[bill.status] || { label: bill.status, className: "bg-gray-100 text-gray-600" };
                  return (
                    <div key={bill.id} className="py-2 flex items-center justify-between gap-2 text-xs">
                      <div className="min-w-0">
                        <p className="text-gray-700 font-medium truncate">
                          {TYPE_LABELS[bill.billing_type] || "账单"}
                          {bill.order_id ? ` · 订单 #${bill.order_id}` : bill.pool_id ? ` · 池 #${bill.pool_id}` : ""}
                        </p>
                        <p className="text-gray-400 mt-0.5">应还 {formatDate(bill.due_at)}</p>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="font-medium text-gray-800">{formatJpy(bill.amount_jpy)}</span>
                        <Badge className={`text-[10px] ${meta.className}`}>{meta.label}</Badge>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
