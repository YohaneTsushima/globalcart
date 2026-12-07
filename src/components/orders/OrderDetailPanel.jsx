/**
 * 实物订单详情面板
 * 专门用于显示实物订单的所有属性信息
 * 参考票务订单详情面板布局设计
 */
import { useState, useEffect } from "react";
import { X, ShoppingBag, Package, CreditCard, FileText, Image as ImageIcon, Pencil, Check, ExternalLink, AlertTriangle, Settings } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { ImageWithViewer } from "@/components/common/ImageViewer";
import OrderMessageThread from "@/components/orders/OrderMessageThread";
import OrderCancellationModule from "@/components/orders/OrderCancellationModule";
import OrderStorageInfo from "@/components/orders/OrderStorageInfo";
import { useAuth } from "@/lib/AuthContext";
import { usePermissions } from "@/hooks/usePermissions";
import { base44 } from "@/api/base44Client";
import { updateOrder, shippingPoolApi } from "@/lib/tenantApi";
import { toast } from "sonner";
import { Textarea } from "@/components/ui/textarea";
import { getStatusLabel, getStatusColor } from "@/lib/orderStatus";
import { resolveStoreTag, findMatchedRule, getOnlineStoreRules } from "@/lib/onlineStoreTag";

const ORDER_STATUS_LABELS = {
  draft: "草稿",
  submitted: "已提交",
  price_confirmed: "已报价",
  payment_pending: "待付款",
  payment_confirmed: "已付款",
  purchasing: "采购中",
  purchased: "已购买",
  awaiting_shipment: "等待发货",
  in_warehouse: "已入库",
  shipping_fee_pending: "待付运费",
  notified_shipment: "已通知发货",
  shipped: "已发货",
  delivered: "已收货",
  cancelled: "已取消",
};

const ORDER_STATUS_COLORS = {
  draft: "bg-gray-100 text-gray-700",
  submitted: "bg-blue-100 text-blue-700",
  price_confirmed: "bg-blue-100 text-blue-700",
  payment_pending: "bg-orange-100 text-orange-700",
  payment_confirmed: "bg-green-100 text-green-700",
  purchasing: "bg-purple-100 text-purple-700",
  purchased: "bg-purple-100 text-purple-700",
  awaiting_shipment: "bg-teal-100 text-teal-700",
  in_warehouse: "bg-green-100 text-green-700",
  shipping_fee_pending: "bg-orange-100 text-orange-700",
  notified_shipment: "bg-teal-100 text-teal-700",
  shipped: "bg-teal-100 text-teal-700",
  delivered: "bg-green-200 text-green-800",
  cancelled: "bg-red-100 text-red-700",
};

const PAYMENT_METHOD_LABELS = {
  alipay: "支付宝",
  wechatpay: "微信支付",
  paypay: "PayPay",
  paypal: "PayPal",
  credit_card: "信用卡",
  bank_transfer: "银行转账",
  other: "其他",
};

export default function OrderDetailPanel({ orderId, onClose, onRefresh, currentUser, allowSplitAfterWarehouse = false, onAdminEdit }) {
  const [activeTab, setActiveTab] = useState("overview");
  const { user: authUser } = useAuth();
  const { can } = usePermissions();
  const actualCurrentUser = currentUser || authUser;
  const isAdmin = actualCurrentUser?.role === "ROLE_ADMIN" || actualCurrentUser?.role === "ROLE_TENANT_ADMIN"
  const canUpdateStatus = can("order:update") || isAdmin;
  const [statusUpdating, setStatusUpdating] = useState(false);
  const [uploadingImage, setUploadingImage] = useState(false);
  const [editingNote, setEditingNote] = useState(false);
  const [noteText, setNoteText] = useState("");
  const [order, setOrder] = useState(null);
  const [loading, setLoading] = useState(true);
  const [poolFees, setPoolFees] = useState(null);
  const [storeTagRules, setStoreTagRules] = useState([]);

  // 商城标签规则：只用于给历史订单展示「识别依据」，不参与标签本身的计算
  useEffect(() => {
    let cancelled = false;
    getOnlineStoreRules()
      .then(rules => { if (!cancelled) setStoreTagRules(rules || []); })
      .catch(() => {});
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    if (!orderId) return;
    let cancelled = false;
    base44.functions.invoke('order/info/orderDetail', { id: orderId })
      .then(res => {
        if (!cancelled) {
          const data = res?.data;
          setOrder(data);
          setNoteText(data?.admin_note || "");
          setLoading(false);
        }
      })
      .catch(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [orderId]);

  useEffect(() => {
    if (activeTab !== "fees" || !order?.consolidation_pool_id) return;
    let cancelled = false;
    shippingPoolApi.fees(order.consolidation_pool_id)
      .then(res => {
        if (!cancelled) setPoolFees(res);
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [activeTab, order?.consolidation_pool_id]);

  const formatCurrency = (amount, currency = "JPY") => {
    if (!amount || amount <= 0) return "-";
    if (currency === "JPY") {
      return `${Math.round(amount).toLocaleString()} JPY`;
    }
    // CNY 等货币显示两位小数，去掉末尾多余的 0
    return `${currency} ${parseFloat(amount.toFixed(2))}`;
  };

  const formatDate = (dateStr) => {
    if (!dateStr) return "-";
    return new Date(dateStr).toLocaleString("zh-CN", { 
      year: "numeric", 
      month: "2-digit", 
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit"
    });
  };

  const handleNoteSave = async () => {
    setStatusUpdating(true);
    try {
      await updateOrder(order.id, { admin_note: noteText });
      toast.success("备注已保存");
      setEditingNote(false);
      onRefresh?.();
    } catch (error) {
      toast.error("保存失败：" + error.message);
    } finally {
      setStatusUpdating(false);
    }
  };

  if (loading) {
    return (
      <div className="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-4" onClick={e => { if (e.target === e.currentTarget) onClose(); }}>
        <div className="bg-white rounded-xl shadow-xl w-full max-w-sm p-8 text-center" onMouseDown={e => e.stopPropagation()}>
          <p className="text-gray-500">加载中...</p>
        </div>
      </div>
    );
  }

  if (!order) return null;

  const tabs = [
    { key: "overview", label: "概览" },
    { key: "details", label: "商品详情" },
    { key: "messages", label: "留言 & 取消", badge: (order.unread_roles || []).includes("admin") && isAdmin ? "red" : null },
    { key: "fees", label: "费用明细" },
    { key: "timeline", label: "时间线" },
  ];

  const statusLabel = getStatusLabel(order.order_status, isAdmin ? "admin" : "user");
  const statusColor = getStatusColor(order.order_status, isAdmin ? "admin" : "user");

  return (
    <div className="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-4 overflow-y-auto" onClick={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="bg-white rounded-xl shadow-xl w-full max-w-4xl my-8" onClick={e => e.stopPropagation()}>
        {/* Header */}
        <div className="flex items-start justify-between px-6 py-4 border-b sticky top-0 bg-white rounded-t-xl z-10">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 flex-wrap mb-2">
              <ShoppingBag className="w-5 h-5 text-blue-600" />
              <Badge className={`text-xs ${statusColor}`}>
                {statusLabel}
              </Badge>
              {order.group_buy_request_id && (
                <Badge variant="outline" className="text-xs">
                  拼单订单
                </Badge>
              )}
              {order.supplement_requested && (order.supplement_amount || 0) > 0 && (
                <Badge className="bg-red-100 text-red-700 border-red-200 text-xs">待补款</Badge>
              )}
              <span className="text-xs text-gray-400 font-mono">{order.order_number}</span>
            </div>
            <div className="flex items-center gap-1.5 min-w-0">
              <h2 className="text-lg font-bold text-gray-900 truncate">{order.product_name}</h2>
            </div>
            <p className="text-xs text-gray-500 mt-0.5">
              {order.user_name} · {order.user_email} · ×{order.quantity}
            </p>
          </div>
          <div className="ml-3 flex items-center gap-2 shrink-0">
            {isAdmin && onAdminEdit && (
              <Button size="sm" variant="outline" className="h-8 text-xs" onClick={onAdminEdit}>
                <Settings className="w-3.5 h-3.5 mr-1" />
                管理员操作
              </Button>
            )}
            <button onClick={onClose} className="p-1 hover:bg-gray-100 rounded">
              <X className="w-5 h-5 text-gray-500" />
            </button>
          </div>
        </div>

        {/* Tabs */}
        <div className="flex border-b px-6 sticky top-[73px] bg-white z-10 items-center">
          {tabs.map(t => (
            <button 
              key={t.key} 
              onClick={() => setActiveTab(t.key)}
              className={`px-4 py-2.5 text-sm font-medium transition-colors border-b-2 ${
                activeTab === t.key 
                  ? "border-blue-600 text-blue-600" 
                  : "border-transparent text-gray-500 hover:text-gray-700"
              }`}
            >
              {t.label}
              {t.badge && (
                <span className="ml-1.5 w-2 h-2 rounded-full bg-red-500 inline-block" />
              )}
            </button>
          ))}
        </div>

        {/* Content */}
        <div className="p-6 max-h-[calc(90vh-200px)] overflow-y-auto">
          
          {/* ===== OVERVIEW TAB ===== */}
          {activeTab === "overview" && (
            <div className="space-y-6">
              {/* Key metrics */}
              <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                <div className="bg-blue-50 border border-blue-100 rounded-lg p-3">
                  <div className="text-xs text-blue-600 mb-1">日元货款</div>
                  <div className="text-lg font-bold text-blue-700">
                    {order.estimated_jpy ? `${Math.round(order.estimated_jpy).toLocaleString()} JPY` : "-"}
                  </div>
                </div>
                <div className="bg-green-50 border border-green-100 rounded-lg p-3">
                  <div className="text-xs text-green-600 mb-1">已付金额</div>
                  <div className="text-lg font-bold text-green-700">
                    {order.paid_amount ? formatCurrency(order.paid_amount, order.payment_currency || order.prepayment_currency) : "-"}
                  </div>
                </div>
                <div className="bg-purple-50 border border-purple-100 rounded-lg p-3">
                  <div className="text-xs text-purple-600 mb-1">{order.payment_mode === 'fullpay_once' ? '日元货款总额' : '预付款'}</div>
                  <div className="text-lg font-bold text-purple-700">
                    {(() => {
                      if (order.payment_mode === 'fullpay_once') {
                        return order.full_payment_amount ? formatCurrency(order.full_payment_amount, 'JPY') : "-";
                      } else {
                        return order.prepayment_amount ? formatCurrency(order.prepayment_amount, 'JPY') : "-";
                      }
                    })()}
                  </div>
                </div>
                <div className="bg-orange-50 border border-orange-100 rounded-lg p-3">
                  <div className="text-xs text-orange-600 mb-1">支付方式</div>
                  <div className="text-sm font-bold text-orange-700">
                    {order.order_status === 'payment_pending' ? '-' : PAYMENT_METHOD_LABELS[order.payment_method] || order.payment_method || "-"}
                  </div>
                </div>
              </div>

              {/* Product image */}
              {order.product_image_url && (
                <div>
                  <div className="text-sm font-semibold text-gray-700 mb-2 flex items-center gap-2">
                    <ImageIcon className="w-4 h-4" />商品图片
                  </div>
                  <div className="flex flex-col items-center">
                    <ImageWithViewer src={order.product_image_url} alt="商品图片">
                      <img src={order.product_image_url} alt="商品图片" 
                        className="w-full max-w-md h-64 rounded-lg border object-cover cursor-pointer hover:opacity-80 transition-opacity" />
                    </ImageWithViewer>
                  </div>
                </div>
              )}

              {/* Product links */}
              {order.product_url && (
                <div>
                  <div className="text-sm font-semibold text-gray-700 mb-2 flex items-center gap-2">
                    <FileText className="w-4 h-4" />商品链接
                  </div>
                  <div className="bg-gray-50 rounded-lg p-3 space-y-1">
                    {order.product_url.split('\n').filter(Boolean).map((url, idx) => (
                      <div key={idx} className="flex items-center gap-1.5">
                        <ExternalLink className="w-3 h-3 text-gray-400 shrink-0" />
                        <a
                          href={url.trim()}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-sm text-blue-600 hover:text-blue-800 hover:underline block truncate"
                          title={url.trim()}
                        >
                          {url.trim()}
                        </a>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Notes */}
              {order.user_note && (
                <div>
                  <div className="text-sm font-semibold text-gray-700 mb-2">用户备注</div>
                  <div className="bg-yellow-50 border border-yellow-100 rounded-lg p-3 text-sm text-yellow-800 whitespace-pre-wrap">
                    {order.user_note}
                  </div>
                </div>
              )}

              {/* Admin note */}
              <div>
                <div className="flex items-center justify-between mb-2">
                  <div className="text-sm font-semibold text-gray-700">管理员备注</div>
                  {isAdmin && !editingNote && (
                    <button onClick={() => { setNoteText(order.admin_note || ""); setEditingNote(true); }}
                      className="p-1 rounded hover:bg-gray-200 text-gray-400 hover:text-gray-600">
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
                {editingNote ? (
                  <div className="space-y-2">
                    <Textarea
                      value={noteText}
                      onChange={(e) => setNoteText(e.target.value)}
                      className="min-h-[100px] text-sm"
                    />
                    <div className="flex gap-2">
                      <Button size="sm" className="bg-blue-600 hover:bg-blue-700" onClick={handleNoteSave} disabled={statusUpdating}>
                        {statusUpdating ? <><Pencil className="w-3.5 h-3.5 mr-1" />保存中...</> : <><Check className="w-3.5 h-3.5 mr-1" />保存</>}
                      </Button>
                      <Button size="sm" variant="outline" onClick={() => setEditingNote(false)} disabled={statusUpdating}>取消</Button>
                    </div>
                  </div>
                ) : (
                  <div className="bg-gray-50 rounded-lg p-3 text-sm text-gray-700 whitespace-pre-wrap">
                    {order.admin_note || "暂无备注"}
                  </div>
                )}
              </div>

              {/* Other images */}
              {(order.payment_proof_url || order.purchase_screenshot_url || order.arrival_photo_url || order.storage_image) && (
                <div>
                  <div className="text-sm font-semibold text-gray-700 mb-2 flex items-center gap-2">
                    <ImageIcon className="w-4 h-4" />其他图片
                  </div>
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                    {order.payment_proof_url && (
                      <div className="flex flex-col items-center gap-1">
                        <ImageWithViewer src={order.payment_proof_url} alt="付款凭证">
                          <img src={order.payment_proof_url} alt="付款凭证" 
                            className="w-full h-24 rounded-lg border object-cover cursor-pointer hover:opacity-80 transition-opacity" />
                        </ImageWithViewer>
                        <span className="text-[10px] text-gray-400">付款凭证</span>
                      </div>
                    )}
                    {order.purchase_screenshot_url && (
                      <div className="flex flex-col items-center gap-1">
                        <ImageWithViewer src={order.purchase_screenshot_url} alt="购买截图">
                          <img src={order.purchase_screenshot_url} alt="购买截图" 
                            className="w-full h-24 rounded-lg border object-cover cursor-pointer hover:opacity-80 transition-opacity" />
                        </ImageWithViewer>
                        <span className="text-[10px] text-gray-400">购买截图</span>
                      </div>
                    )}
                    {order.storage_image && (
                      <div className="flex flex-col items-center gap-1">
                        <ImageWithViewer src={order.storage_image} alt="到货图片">
                          <img src={order.storage_image} alt="到货图片" 
                            className="w-full h-24 rounded-lg border object-cover cursor-pointer hover:opacity-80 transition-opacity" />
                        </ImageWithViewer>
                        <span className="text-[10px] text-gray-400">到货图片</span>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* ===== DETAILS TAB ===== */}
          {activeTab === "details" && (
            <div className="space-y-5">
              {/* Order info */}
              <div className="bg-gray-50 rounded-lg p-4 space-y-2">
                <div className="text-sm font-semibold text-gray-700 mb-2">订单信息</div>
                <div className="space-y-1.5 text-sm">
                  <div className="flex justify-between">
                    <span className="text-gray-500">订单号</span>
                    <span className="font-medium text-gray-900 font-mono">{order.order_number}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-gray-500">商品名称</span>
                    <span className="font-medium text-gray-900">{order.product_name}</span>
                  </div>
                  {(order.online_store_tag || order.product_url) && (() => {
                    const storeTag = resolveStoreTag(order, storeTagRules);
                    const firstUrl = String(order.product_url || "").split("\n").map(s => s.trim()).filter(Boolean)[0] || "";
                    const keyword = storeTag.matched_rule?.keyword || findMatchedRule(firstUrl, storeTagRules)?.keyword;
                    return (
                      <div className="flex justify-between items-center">
                        <span className="text-gray-500">商城标签</span>
                        <span className="flex items-center gap-1.5">
                          <Badge className={`text-xs ${storeTag.tag_color}`}>{storeTag.tag_label}</Badge>
                          {keyword && <span className="text-[11px] text-gray-400">关键词：{keyword}</span>}
                        </span>
                      </div>
                    );
                  })()}
                  {/* <div className="flex justify-between">
                    <span className="text-gray-500">数量</span>
                    <span className="font-medium text-gray-900">×{order.quantity}</span>
                  </div> */}
                  <div className="flex justify-between">
                    <span className="text-gray-500">订单状态</span>
                    <Badge className={`text-xs ${statusColor}`}>{statusLabel}</Badge>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-gray-500">提交日期</span>
                    <span className="font-medium text-gray-900">{formatDate(order.created_date)}</span>
                  </div>
                  {order.payment_due_date && (
                    <div className="flex justify-between">
                      <span className="text-gray-500">付款截止</span>
                      <span className="font-medium text-orange-700">{formatDate(order.payment_due_date)}</span>
                    </div>
                  )}
                </div>
              </div>

              {/* 仓储信息（入库后显示存放天数、期限与超期费用） */}
              {order.in_warehouse_date && (
                <OrderStorageInfo order={order} />
              )}

              {/* Payment info */}
              {order.order_status !== 'payment_pending' && (
              <div className="bg-gray-50 rounded-lg p-4 space-y-2">
                <div className="text-sm font-semibold text-gray-700 mb-2">支付信息</div>
                <div className="space-y-1.5 text-sm">
                  <div className="flex justify-between">
                    <span className="text-gray-500">支付方式</span>
                    <span className="font-medium text-gray-900">
                      {PAYMENT_METHOD_LABELS[order.payment_method] || order.payment_method || "-"}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-gray-500">支付模式</span>
                    <span className="font-medium text-gray-900">
                      {{ 
                        prepay: "预付款", 
                        deferred: "后付款", 
                        fullpay_once: "一次付清", 
                        credit: "记账" 
                      }[order.payment_mode] || order.payment_mode || "-"}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-gray-500">支付状态</span>
                    <span className="font-medium text-gray-900">
                      {{ 
                        pending: "待处理", 
                        awaiting_payment: "待付款", 
                        awaiting_confirmation: "待确认", 
                        deferred: "后付款（运费时结算）", 
                        paid: "已付款", 
                        underpaid: "不足额", 
                        overpaid: "超额", 
                        confirmed: "已确认" 
                      }[order.payment_status] || order.payment_status || "-"}
                    </span>
                  </div>
                  {order.tracking_number && (
                    <div className="flex justify-between">
                      <span className="text-gray-500">运单号</span>
                      <span className="font-medium text-teal-700 font-mono">{order.tracking_number}</span>
                    </div>
                  )}
                </div>
              </div>
              )}

              {/* Addons */}
              {((order.selected_addons || []).length > 0 || (order.selected_addon_ids || []).length > 0) && (
                <div className="bg-purple-50 border border-purple-100 rounded-lg p-4 space-y-2">
                  <div className="text-sm font-semibold text-purple-700 mb-2">增值服务</div>
                  <div className="space-y-1">
                    {(order.selected_addons || []).length > 0
                      ? (order.selected_addons).map((a, i) => {
                          const customFee = (order.custom_addon_fee || []).find(c => c.id === a.id);
                          const hasCustom = customFee && customFee.fee !== undefined;
                          return (
                            <div key={i} className="flex flex-col">
                              <div className="flex items-center justify-between text-sm">
                                <span className="text-gray-700">{a.service_name || a.id}</span>
                                {(parseFloat(a.fee) > 0) && (
                                  <span className={`font-medium ${hasCustom ? "line-through text-gray-400" : "text-purple-700"}`}>
                                    +{a.fee_currency || "JPY"} {Math.round(parseFloat(a.fee))}
                                  </span>
                                )}
                              </div>
                              {hasCustom && (
                                <div className="text-xs text-purple-500 text-right">
                                  用户自定义 +{a.fee_currency || "JPY"} {Math.round(parseFloat(customFee.fee))}
                                </div>
                              )}
                            </div>
                          );
                        })
                      : (order.selected_addon_ids || []).map((id, i) => (
                          <div key={i} className="flex items-center text-sm">
                            <span className="text-gray-500 font-mono">{id}</span>
                          </div>
                        ))
                    }
                  </div>
                </div>
              )}

              {/* Group buy info */}
              {order.group_buy_request_id && (
                <div className="bg-indigo-50 border border-indigo-200 rounded-lg p-4 space-y-2">
                  <div className="flex items-center gap-1.5 text-sm font-semibold text-indigo-800">
                    <Package className="w-4 h-4" />
                    拼单信息
                  </div>
                  <div className="space-y-1 text-sm">
                    {order.group_buy_request_title && (
                      <div className="flex justify-between">
                        <span className="text-indigo-600">拼单标题</span>
                        <span className="font-medium text-indigo-700">{order.group_buy_request_title}</span>
                      </div>
                    )}
                    <div className="flex justify-between">
                      <span className="text-indigo-600">分摊运费</span>
                      <span className="font-semibold text-indigo-700">
                        {order.group_buy_allocated_shipping_fee_jpy != null
                          ? `¥ ${Number(order.group_buy_allocated_shipping_fee_jpy).toLocaleString()}`
                          : '-'}
                      </span>
                    </div>
                  </div>
                </div>
              )}

              {/* Supplement info */}
              {order.supplement_requested && (order.supplement_amount || 0) > 0 && (
                <div className="bg-red-50 border border-red-200 rounded-lg p-4 space-y-2">
                  <div className="text-sm font-semibold text-red-800">补款信息</div>
                  <div className="flex justify-between text-sm">
                    <span className="text-red-600">补款金额</span>
                    <span className="font-bold text-red-700">{formatCurrency(order.supplement_amount, order.prepayment_currency)}</span>
                  </div>
                  <div className="flex justify-between text-sm">
                    <span className="text-red-600">补款状态</span>
                    <Badge className={order.supplement_paid ? "bg-green-100 text-green-700" : "bg-yellow-100 text-yellow-700"}>
                      {order.supplement_paid ? "已支付" : "待支付"}
                    </Badge>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* ===== MESSAGES & CANCEL TAB ===== */}
          {activeTab === "messages" && (
            <div className="space-y-4">
              {/* 已取消订单：展示取消理由与取消时间 */}
              {order.order_status === "cancelled" && (
                <div className="border border-red-200 bg-red-50/60 rounded-lg p-3 space-y-1.5">
                  <div className="flex items-center gap-1.5 text-sm font-medium text-red-700">
                    <AlertTriangle className="w-4 h-4" />取消理由
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {order.cancel_category && (
                      <Badge className="bg-white text-red-700 border border-red-200">{order.cancel_category}</Badge>
                    )}
                    {order.cancelled_at && (
                      <span className="text-xs text-gray-500">取消时间：{formatDate(order.cancelled_at)}</span>
                    )}
                  </div>
                  <p className="text-sm text-gray-700 whitespace-pre-wrap">
                    {order.cancel_reason || "（未记录取消理由）"}
                  </p>
                </div>
              )}

              {/* Message thread */}
              <OrderMessageThread
                order={order}
                currentUser={actualCurrentUser}
                isAdmin={isAdmin}
                hideHistory={false}
                onMessageSent={onRefresh}
              />

              {/* Cancellation module */}
              {isAdmin && order.order_status !== "cancelled" && (
                <div className="border-t pt-4">
                  <OrderCancellationModule
                    order={order}
                    compact
                    isAdmin={isAdmin}
                    onSuccess={() => {
                      onRefresh?.();
                    }}
                  />
                </div>
              )}
            </div>
          )}

          {/* ===== FEES TAB ===== */}
          {activeTab === "fees" && (
            <div className="space-y-4">
              {/* 商品费用详细构成 */}
              <div className="bg-gradient-to-br from-green-50 to-emerald-50 border border-green-200 rounded-lg p-4 space-y-3">
                <div className="flex items-center gap-2 text-sm font-semibold text-green-900">
                  <CreditCard className="w-4 h-4" />商品费用详细构成
                </div>
                <div className="space-y-2 text-sm">
                  {/* Base item cost */}
                  <div className="flex justify-between items-center py-1">
                    <span className="text-green-700">商品日元货款</span>
                    <span className="font-medium text-green-900">
                      {order.estimated_jpy ? `${Math.round(order.estimated_jpy).toLocaleString()} JPY` : "-"}
                    </span>
                  </div>

                  {/* Addon fees */}
                  {(order.selected_addons || []).length > 0 && (
                    <>
                      <div className="flex justify-between items-center py-1">
                        <span className="text-green-700">增值服务费</span>
                        <span className="font-medium text-green-900">
                          {formatCurrency((order.selected_addons || []).reduce((sum, a) => {
                            const customFee = (order.custom_addon_fee || []).find(c => c.id === a.id);
                            return sum + (customFee ? (parseFloat(customFee.fee) || 0) : (parseFloat(a.fee) || 0));
                          }, 0))}
                        </span>
                      </div>
                      <div className="text-xs text-green-600 pl-3">
                        {(order.selected_addons || []).map((a, i) => {
                          const customFee = (order.custom_addon_fee || []).find(c => c.id === a.id);
                          const hasCustom = customFee && customFee.fee !== undefined;
                          return (
                            <div key={i}>
                              <div className="flex justify-between">
                                <span>{a.service_name || a.id}</span>
                                <span className={hasCustom ? "line-through text-gray-400" : ""}>
                                  {formatCurrency(parseFloat(a.fee) || 0, a.fee_currency)}
                                </span>
                              </div>
                              {hasCustom && (
                                <div className="flex justify-between text-green-500">
                                  <span>用户自定义</span>
                                  <span>{formatCurrency(parseFloat(customFee.fee) || 0, a.fee_currency)}</span>
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </>
                  )}

                  {/* Payment surcharge */}
                  {(order.payment_surcharge_jpy || order.service_fee_amount || 0) > 0 && (
                    <div className="flex justify-between items-center py-1">
                      <span className="text-green-700">支付方式服务费</span>
                      <span className="font-medium text-green-900">{formatCurrency(order.payment_surcharge_jpy || order.service_fee_amount)}</span>
                    </div>
                  )}

                  {/* Shipping fee */}
                  {(order.shipping_fee_amount || 0) > 0 && (
                    <div className="flex justify-between items-center py-1">
                      <span className="text-green-700">运费</span>
                      <span className="font-medium text-green-900">
                        {formatCurrency(order.shipping_fee_amount, order.shipping_fee_currency)}
                      </span>
                    </div>
                  )}

                  {/* Subtotal：预付款金额存的是 prepayment_amount（后端 DTO 不带 _jpy 后缀），后付款则显示货款 */}
                  {order.payment_mode !== 'fullpay_once' && (() => {
                    const prepayAmount = order.prepayment_amount_jpy ?? order.prepayment_amount;
                    const isDeferred = order.payment_mode === 'deferred';
                    const balanceDue = Number(order.order_balance_due_jpy || 0);
                    const balanceSurcharge = Number(order.order_balance_surcharge_jpy || 0);
                    const hasBalance = balanceDue > 0 || balanceSurcharge > 0;
                    const balanceSettled = !!order.order_balance_settled;
                    // 有尾款时显示「货款总额 = 预付款 + 尾款」，避免只写 80% 让人以为总额就是 92
                    const goodsTotal = Number(prepayAmount || 0) + balanceDue + balanceSurcharge;
                    const label = isDeferred ? '货款（后付款，运费时结清）' : (hasBalance ? '货款总额' : '预付款总额');
                    // prepayment_amount 一律按 JPY 存（prepayment_currency 可能被写成付款币种），没有金额就不渲染
                    if (prepayAmount == null || Number(prepayAmount) <= 0) return null;
                    return (
                      <>
                        <div className="border-t border-green-300 pt-2 flex justify-between items-center text-base">
                          <span className="font-semibold text-green-900">{label}</span>
                          <span className="font-bold text-green-900">
                            {formatCurrency(hasBalance ? goodsTotal : Number(prepayAmount), 'JPY')}
                          </span>
                        </div>
                        {hasBalance && (
                          <div className="flex justify-between items-center text-xs text-green-600 pb-1">
                            <span>
                              已预付 {formatCurrency(Number(prepayAmount), 'JPY')}
                              {balanceSurcharge > 0 && ` · 尾款加值 ${formatCurrency(balanceSurcharge, 'JPY')}`}
                            </span>
                            <span className={balanceSettled ? "text-green-600" : "text-amber-600"}>
                              尾款 {formatCurrency(balanceDue, 'JPY')}{balanceSettled ? '（已随运费支付）' : '（随运费支付）'}
                            </span>
                          </div>
                        )}
                      </>
                    );
                  })()}

                  {/* 记账订单走 credit_bill 扣额度，payment_method.paid_amount 为 0，单独标一行避免看起来「没付」 */}
                  {!(order.paid_amount > 0) && String(order.payment_mode || "").startsWith("credit") && Number(order.prepayment_amount || 0) > 0 && (
                    <div className="flex justify-between items-center py-1 text-blue-700">
                      <span>已记账</span>
                      <span className="font-medium">
                        {formatCurrency(Number(order.prepayment_amount), 'JPY')}（记入记账账单，月结）
                      </span>
                    </div>
                  )}

                  {/* Paid amount */}
                  {(order.paid_amount || 0) > 0 && (() => {
                    const paidCurrency = order.payment_currency || order.prepayment_currency;
                    const paidAmountJpy = (order?.paid_amount_jpy || order?.prepayment_amount || order?.full_payment_amount)
                      || (paidCurrency === 'CNY' && order.prepayment_rate_jpy_cny
                        ? Math.round(order.paid_amount / order.prepayment_rate_jpy_cny)
                        : order.paid_amount);
                    return (
                      <div className="flex justify-between items-center py-1 text-blue-700">
                        <span>已付金额</span>
                        <span className="font-medium">
                          {paidCurrency === 'JPY'
                            ? formatCurrency(order.paid_amount, paidCurrency)
                            : `JPY ${Math.round(paidAmountJpy).toLocaleString()} (≈${parseFloat(Number(order.paid_amount).toFixed(2))} ${paidCurrency})`}
                        </span>
                      </div>
                    );
                  })()}

                  {/* Balance credit */}
                  {(order.balance_credit || 0) > 0 && (
                    <div className="flex justify-between items-center py-1 text-purple-700">
                      <span>余额抵扣</span>
                      <span className="font-medium">-{formatCurrency(order.balance_credit, order.prepayment_currency)}</span>
                    </div>
                  )}
                </div>
              </div>

              {/* 运费详细构成 - 有 poolFees 才展示 */}
              {poolFees && (
                <div className="bg-gradient-to-br from-green-50 to-emerald-50 border border-green-200 rounded-lg p-4 space-y-3">
                  <div className="flex items-center gap-2 text-sm font-semibold text-green-900">
                    <CreditCard className="w-4 h-4" />运费详细构成
                  </div>
                  <div className="space-y-2 text-sm">
                    {(poolFees.item_size_extra_fee || 0) > 0 && (
                      <div className="flex justify-between items-center py-1">
                        <span className="text-green-700">物品尺寸追加费</span>
                        <span className="font-medium text-green-900">{formatCurrency(poolFees.item_size_extra_fee)}</span>
                      </div>
                    )}
                    {(poolFees.selected_addons || []).length > 0 && (
                      <>
                        <div className="flex justify-between items-center py-1">
                          <span className="text-green-700">发货增值服务</span>
                          <span className="font-medium text-green-900">{formatCurrency(poolFees.addons_fee)}</span>
                        </div>
                        <div className="text-xs text-green-600 pl-3">
                          {(poolFees.selected_addons || []).map((a, i) => {
                            const hasCustom = a.custom_fee != null && a.custom_fee !== undefined;
                            return (
                              <div key={i}>
                                <div className="flex justify-between">
                                  <span>{a.service_name || a.id}</span>
                                  <span className={hasCustom ? "line-through text-gray-400" : ""}>
                                    {formatCurrency(parseFloat(a.fee) || 0, a.fee_currency)}
                                  </span>
                                </div>
                                {hasCustom && (
                                  <div className="flex justify-between text-green-500">
                                    <span>用户自定义</span>
                                    <span>{formatCurrency(parseFloat(a.custom_fee) || 0, a.fee_currency)}</span>
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      </>
                    )}
                    {(poolFees.box_price_jpy || 0) > 0 && (
                      <div className="flex justify-between items-center py-1">
                        <span className="text-green-700">外箱费用</span>
                        <span className="font-medium text-green-900">{formatCurrency(poolFees.box_price_jpy)}</span>
                      </div>
                    )}
                    {(poolFees.shipping_fee_jpy || 0) > 0 && (
                      <div className="flex justify-between items-center py-1">
                        <span className="text-green-700">国际运费</span>
                        <span className="font-medium text-green-900">{formatCurrency(poolFees.shipping_fee_jpy)}</span>
                      </div>
                    )}
                    {(poolFees.packing_fee || 0) > 0 && (
                      <div className="flex justify-between items-center py-1">
                        <span className="text-green-700">捆包作业服务费</span>
                        <span className="font-medium text-green-900">{formatCurrency(poolFees.packing_fee)}</span>
                      </div>
                    )}
                    {(() => {
                      // 预付款尾款：随这次运费一起收，结算后仍展示，标记「已支付」
                      const balanceDue = Number(order.order_balance_due_jpy || 0);
                      const balanceSurcharge = Number(order.order_balance_surcharge_jpy || 0);
                      if (balanceDue <= 0 && balanceSurcharge <= 0) return null;
                      const settled = !!order.order_balance_settled;
                      return (
                        <>
                          {balanceDue > 0 && (
                            <div className="flex justify-between items-center py-1">
                              <span className="text-green-700">货款尾款（预付款剩余）{settled ? '（已支付）' : ''}</span>
                              <span className="font-medium text-green-900">{formatCurrency(balanceDue)}</span>
                            </div>
                          )}
                          {balanceSurcharge > 0 && (
                            <div className="flex justify-between items-center py-1">
                              <span className="text-green-700">尾款加值{settled ? '（已支付）' : ''}</span>
                              <span className="font-medium text-green-900">{formatCurrency(balanceSurcharge)}</span>
                            </div>
                          )}
                        </>
                      );
                    })()}
                  </div>
                </div>
              )}

              {/* 费用总金额 */}
              <div className="bg-gradient-to-br from-green-50 to-emerald-50 border border-green-200 rounded-lg p-4">
                <div className="flex justify-between items-center text-lg">
                  <span className="font-bold text-green-900">费用总金额</span>
                  <span className="font-bold text-green-900">
                    {(
                      (order.estimated_jpy || 0)
                      + (order.selected_addons || []).reduce((sum, a) => {
                          const customFee = (order.custom_addon_fee || []).find(c => c.id === a.id);
                          return sum + (customFee ? (parseFloat(customFee.fee) || 0) : (parseFloat(a.fee) || 0));
                        }, 0)
                      + (order.payment_surcharge_jpy || order.service_fee_amount || 0)
                      + (poolFees ? (
                          (poolFees.item_size_extra_fee || 0)
                          + (poolFees.selected_addons || []).reduce((sum, a) => sum + (parseFloat(a.custom_fee != null ? a.custom_fee : a.fee) || 0), 0)
                          + (poolFees.box_price_jpy || 0)
                          + (poolFees.shipping_fee_jpy || 0)
                          + (poolFees.packing_fee || 0)
                        ) : (
                          (order.shipping_fee_amount || 0)
                        ))
                    ).toLocaleString()} JPY
                  </span>
                </div>
              </div>
            </div>
          )}

          {/* ===== TIMELINE TAB ===== */}
          {activeTab === "timeline" && (
            <div className="space-y-4">
              {/* Order timeline */}
              <div className="border border-gray-200 rounded-lg p-4 space-y-3">
                <div className="text-sm font-semibold text-gray-700 mb-3">订单时间线</div>
                <div className="space-y-3">
                  <div className="flex items-start gap-3">
                    <div className="w-2 h-2 rounded-full bg-gray-400 mt-1.5" />
                    <div className="flex-1">
                      <div className="text-sm font-medium text-gray-900">订单创建</div>
                      <div className="text-xs text-gray-500">{formatDate(order.created_date)}</div>
                    </div>
                  </div>
                  {(order?.submit_date ||order?.created_date) && (
                    <div className="flex items-start gap-3">
                      <div className="w-2 h-2 rounded-full bg-blue-500 mt-1.5" />
                      <div className="flex-1">
                        <div className="text-sm font-medium text-gray-900">提交日期</div>
                        <div className="text-xs text-gray-500">{formatDate(order.created_date)}</div>
                      </div>
                    </div>
                  )}
                  {order.purchased_date && (
                    <div className="flex items-start gap-3">
                      <div className="w-2 h-2 rounded-full bg-purple-500 mt-1.5" />
                      <div className="flex-1">
                        <div className="text-sm font-medium text-gray-900">已购买</div>
                        <div className="text-xs text-gray-500">{formatDate(order.purchased_date)}</div>
                      </div>
                    </div>
                  )}
                  {order.in_warehouse_date && (
                    <div className="flex items-start gap-3">
                      <div className="w-2 h-2 rounded-full bg-green-500 mt-1.5" />
                      <div className="flex-1">
                        <div className="text-sm font-medium text-gray-900">已入库</div>
                        <div className="text-xs text-gray-500">{formatDate(order.in_warehouse_date)}</div>
                      </div>
                    </div>
                  )}
                  {order.shipped_date && (
                    <div className="flex items-start gap-3">
                      <div className="w-2 h-2 rounded-full bg-teal-500 mt-1.5" />
                      <div className="flex-1">
                        <div className="text-sm font-medium text-gray-900">已发货</div>
                        <div className="text-xs text-gray-500">{formatDate(order.shipped_date)}</div>
                      </div>
                    </div>
                  )}
                  {order.transit_shipped_date && (
                    <div className="flex items-start gap-3">
                      <div className="w-2 h-2 rounded-full bg-indigo-500 mt-1.5" />
                      <div className="flex-1">
                        <div className="text-sm font-medium text-gray-900">中转发货</div>
                        <div className="text-xs text-gray-500">{formatDate(order.transit_shipped_date)}</div>
                      </div>
                    </div>
                  )}
                  {order.expected_arrival_date && (
                    <div className="flex items-start gap-3">
                      <div className="w-2 h-2 rounded-full bg-amber-500 mt-1.5" />
                      <div className="flex-1">
                        <div className="text-sm font-medium text-gray-900">预计到货</div>
                        <div className="text-xs text-gray-500">{formatDate(order.expected_arrival_date)}</div>
                      </div>
                    </div>
                  )}
                  {order.cancelled_at && (
                    <div className="flex items-start gap-3">
                      <div className="w-2 h-2 rounded-full bg-red-500 mt-1.5" />
                      <div className="flex-1">
                        <div className="text-sm font-medium text-gray-900">订单取消</div>
                        <div className="text-xs text-gray-500">{formatDate(order.cancelled_at)}</div>
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {/* Messages timeline */}
              {(order.messages || []).length > 0 && (
                <div className="border border-gray-200 rounded-lg p-4 space-y-3">
                  <div className="text-sm font-semibold text-gray-700 mb-3">留言记录</div>
                  <div className="space-y-3 max-h-64 overflow-y-auto">
                    {order.messages.slice(-10).map((msg, i) => (
                      <div key={i} className={`flex items-start gap-3 ${msg.role === "admin" ? "flex-row-reverse" : ""}`}>
                        <div className={`w-8 h-8 rounded-full flex items-center justify-center flex-shrink-0 text-xs font-medium ${
                          msg.role === "admin" ? "bg-blue-100 text-blue-700" : "bg-gray-100 text-gray-700"
                        }`}>
                          {msg.role === "admin" ? "管" : "用"}
                        </div>
                        <div className={`flex-1 ${msg.role === "admin" ? "text-right" : ""}`}>
                          <div className={`inline-block px-3 py-2 rounded-lg text-sm ${
                            msg.role === "admin" ? "bg-blue-50 text-blue-800" : "bg-gray-50 text-gray-800"
                          }`}>
                            {msg.content}
                          </div>
                          <div className="text-xs text-gray-400 mt-1">{formatDate(msg.timestamp)}</div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* 底部关闭按钮 */}
        <div className="sticky bottom-0 bg-white border-t px-6 py-3 flex justify-end rounded-b-xl">
          <Button variant="outline" onClick={onClose}>
            关闭
          </Button>
        </div>
      </div>
    </div>
  );
}