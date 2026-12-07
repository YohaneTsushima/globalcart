import { useState, useEffect } from "react";
import { detectPrimaryStoreTagResult } from "@/lib/onlineStoreTag";
import { base44 } from "@/api/base44Client";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { useAuth } from "@/lib/AuthContext";
import { timePage } from "@/lib/timing";
import { useNavigate } from "react-router-dom";
import { createPageUrl } from "@/utils";
import { ShoppingBag, Info, Plus, X, HelpCircle, AlertTriangle, Lock, Truck, ChevronDown, Scissors, Star } from "lucide-react";
import { usePermissions } from "@/hooks/usePermissions";
import FeeCalculator from "@/components/orders/FeeCalculator";
import PaymentSection from "@/components/orders/PaymentSection";
import ImageUploader from "@/components/common/ImageUploader";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Alert, AlertDescription } from "@/components/ui/alert";
import ConfirmDialog from "@/components/common/ConfirmDialog";
import { Checkbox } from "@/components/ui/checkbox";
import { Collapsible, CollapsibleTrigger, CollapsibleContent } from "@/components/ui/collapsible";
import { toast } from "sonner";
import { t, getLocale } from "@/lib/i18n";

// Default prepay rate fallback
const DEFAULT_PREPAY_RATE = 0.80;

// 拆单序号（一、二、三……）
const CN_NUMBERS = ["一", "二", "三", "四", "五", "六", "七", "八", "九", "十"];

// 前端 paymentMode → 后端 payment_mode；记账的周结/月结统一走后端 credit 分支
const PAYMENT_MODE_MAP = {
  prepay: "prepay",
  fullpay: "fullpay_once",
  deferred: "deferred",
  credit_weekly: "credit",
  credit_monthly: "credit",
};

// 后端下发的开关值是字符串（"true"/"false"），必须归一化成布尔再参与判断
const BOOLEAN_SETTING_KEYS = [
  "prepay_enabled",
  "deferred_payment_enabled",
  "pre_shipment_enabled",
  "fullpay_once_enabled",
  "allow_order_split",
  "allow_order_split_after_warehouse",
];

function isSwitchOn(value) {
  if (value === true || value === 1) return true;
  if (typeof value === "string") {
    const v = value.trim().toLowerCase();
    return v === "true" || v === "1" || v === "yes" || v === "on";
  }
  return false;
}

// ────────────────────────────────────────────────────────────────────────────

export default function SubmitOrder() {
  const navigate = useNavigate();
  const { user } = useCurrentUser();
  const { setUser: setAuthUser, setPermissions: setAuthPermissions } = useAuth();
  const { can } = usePermissions();
  const locale = getLocale();
  const canSubmitOrder = can("order:submit_purchase_request");
  // 拆单权限（order:submit_split_request）。
  // 目前拆单按钮只按租户开关 allow_order_split 显示；后续如果要「开关开启 + 该用户有权限」才显示，
  // 把按钮条件改成 `allowOrderSplit && canSplitOrder` 即可，这里先保留变量。
  const canSplitOrder = can("order:submit_split_request");
  const canSelectOrderAddons = can("addon:select_order_value_added_services");
  const canPrePay = can("payment:pre_pay");
  const canFullPay = can("payment:pay_full_amount");
  const [rates, setRates] = useState(null);
  const [settings, setSettings] = useState({});
  const [activeRule, setActiveRule] = useState(null);
  const [productUrls, setProductUrls] = useState([""]);
  const [urlMode, setUrlMode] = useState("multi");
  // 拆单：分割线条数（0 = 1 单，1 = 2 单，2 = 3 单……）
  const [splitIndex, setSplitIndex] = useState(0);
  // 商品链接实时识别的商城标签（仅用于输入框下方预览）
  const [urlTagPreview, setUrlTagPreview] = useState(null);
  const [addonOptions, setAddonOptions] = useState([]);
  const [selectedAddons, setSelectedAddons] = useState([]);
  const [addonCustomFees, setAddonCustomFees] = useState({});
  const [addonFeeErrors, setAddonFeeErrors] = useState({});
  const [addonsOpen, setAddonsOpen] = useState(false);
  const [form, setForm] = useState({
    order_name: "", product_description: "",
    estimated_jpy: "", prepayment_currency: "JPY",
    user_note: "", product_image_url: "", note_image_url: "", online_store_tag: "其它"
  });
  const [calculated, setCalculated] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [dontShowAgain, setDontShowAgain] = useState(false);
  const [pendingForm, setPendingForm] = useState(null);
  const [uploading, setUploading] = useState(false);

  const [paymentMethod, setPaymentMethod] = useState(null);
  const [paymentMethods, setPaymentMethods] = useState([]);
  const [paymentMode, setPaymentMode] = useState("");
  const [userCredit, setUserCredit] = useState(null);
  const [creditDowngradeMsg, setCreditDowngradeMsg] = useState(null);
  const [shippingMethods, setShippingMethods] = useState([]);
  const [pageDataLoading, setPageDataLoading] = useState(true);
  const [userPreference, setUserPreference] = useState(null);

  useEffect(() => {
    setPageDataLoading(true);
    
    // 刷新用户权限
    base44.auth.me().then(res => {
      const d = res?.data ?? res ?? {};
      const u = {
        ...d,
        email: d.userEmail ?? d.email ?? d.user_email,
        full_name: d.displayName ?? d.full_name ?? d.fullName ?? d.user_name,
      };
      setAuthUser(u);
      if (Array.isArray(d.permissions)) setAuthPermissions(d.permissions);
    }).catch(() => {});
    
    // 原有逻辑保持不变...
  }, []);

  useEffect(() => {
    setPageDataLoading(true);

    const timer = timePage('SubmitOrder');
    Promise.all([
      timer.timeCall('getSubmitOrderPageData', () => base44.functions.invoke('config/page/getSubmitOrderPageData', {}))
    ]).then(([r]) => {
      const data = r.data || {};
      setAddonOptions(data.addons || []);
      setRates(data.rates || null);
      setActiveRule(data.active_rule || null);
      const parsed = {};
      Object.entries(data.settings || {}).forEach(([k, v]) => { parsed[k] = v; });
      // 租户级功能开关（SiteSettings），例如 allow_order_split
      Object.entries(data.tenant_settings || {}).forEach(([k, v]) => { parsed[k] = v; });
      // 后端开关是字符串 "true"/"false"，直接当布尔用会把 "false" 判成真，这里统一归一化
      BOOLEAN_SETTING_KEYS.forEach((k) => {
        if (k in parsed) parsed[k] = isSwitchOn(parsed[k]);
      });
      setSettings(parsed);
      // 兼容老版本后端：没有下发 tenant_settings 时才单独补查拆单开关
      if (parsed.allow_order_split === undefined) {
        base44.functions.invoke('mutateTenantEntity/SiteSettings/list', {
          entity: 'SiteSettings', action: 'list', filter: { key: 'allow_order_split' },
        }).then((res) => {
          const rows = Array.isArray(res?.data) ? res.data : [];
          if (rows[0]?.value !== undefined) {
            setSettings((prev) => ({ ...prev, allow_order_split: rows[0].value }));
          }
        }).catch(() => {});
      }
      const prepayOn = isSwitchOn(parsed.prepay_enabled);
      setPaymentMode(prepayOn ? "prepay" : "fullpay");
      setUserCredit(r?.data?.user_credit || null);
      timer.done('data ready');

      setPaymentMethods(r?.data?.payment_methods || []);
      setUserPreference(r?.data?.user_preference || null);
      setPageDataLoading(false);
    }).catch((err) => {
      console.error('SubmitOrder data load failed:', err);
      setPageDataLoading(false);
    });
    
    // base44.functions.invoke('config/page/getPaymentMethod', {})
    //   .then((r) => { setPaymentMethods(r?.data?.payment_methods || []); })
    //   .catch(() => {});
    
    // base44.functions.invoke('shipping/getTenantShippingPools', { action: 'list_shipping_methods' })
    //   .then((r) => { setShippingMethods(r.data?.methods || []); })
    //   .catch(() => {});
  }, []);

  const getAddonTotal = () => selectedAddons.reduce((sum, id) => {
    const opt = addonOptions.find((a) => a.id === id);
    if (!opt) return sum;
    const customFee = addonCustomFees[id];
    const isCustomizable = opt.is_user_customizable;
    const effectiveFee = isCustomizable && customFee !== undefined ? customFee : parseFloat(opt.fee) || 0;
    const feeCur = opt.fee_currency || "JPY";
    if (feeCur === "JPY") return sum + effectiveFee;
    const rateKey = `jpy_${feeCur.toLowerCase()}`;
    const rate = rates?.[rateKey] || 1;
    return sum + effectiveFee / rate;
  }, 0);

  const calculate = async () => {
    const jpy = parseFloat(form.estimated_jpy);
    if (!jpy || jpy <= 0) { setCalculated(null); return; }
    
    const prepayEnabled = settings.prepay_enabled;
    let prepayRatePct = parseFloat(settings.prepay_rate);
    if (isNaN(prepayRatePct) || prepayRatePct <= 0 || prepayRatePct > 100) prepayRatePct = DEFAULT_PREPAY_RATE * 100;
    const prepayRate = prepayEnabled ? prepayRatePct / 100 : 1.0;
    const addonTotalJpy = getAddonTotal();

    let serviceFeeJpy = 0;
    let feeRateDisplay = null;
    let feeSteps = null;

    try {

      if (activeRule) {
        const urlsForTag = urlMode === "textarea"
          ? (productUrls[0] || "").split("\n").map(s => s.trim()).filter(Boolean).join("\n")
          : productUrls.filter(u => u.trim()).join("\n");
        const previewTagResult = await detectPrimaryStoreTagResult(urlsForTag);
        const variables = {
          goodsAmount: jpy,
          orderAmount: jpy,
          itemCount: 1,
          sourceSite: previewTagResult.tag_label || '其它',
          customerLevel: '',
          valueAddedServiceAmount: addonTotalJpy,
          paymentSurcharge: 0,
        };
        // const res = IS_DEV_MOCK
        //   ? { data: { fee: Math.round(variables.goodsAmount * (activeRule.simple_rate / 100)), steps: null } }
        //   : await base44.functions.invoke('serviceFeeRuleEngine', { action: 'evaluate', variables, rule: activeRule });
        const res = { data: { fee: Math.round(variables.goodsAmount * (activeRule.simple_rate / 100)), steps: null } };
        
        serviceFeeJpy = res.data?.fee ?? 0;
        feeRateDisplay = activeRule.name;
        feeSteps = res.data?.steps || null;
      } else {
        const fallbackRate = (parseFloat(settings.service_fee_rate) || 10) / 100;
        serviceFeeJpy = Math.round(jpy * fallbackRate);
        feeRateDisplay = `${(parseFloat(settings.service_fee_rate) || 10).toFixed(0)}%`;
      }
    } catch (err) {
      console.error('calculate serviceFee failed:', err);
      const fallbackRate = (parseFloat(settings.service_fee_rate) || 10) / 100;
      serviceFeeJpy = Math.round(jpy * fallbackRate);
      feeRateDisplay = `${(parseFloat(settings.service_fee_rate) || 10).toFixed(0)}%`;
    }

    const totalJpy = Math.round(jpy + serviceFeeJpy + addonTotalJpy);
    const prepayJpy = Math.round(totalJpy * prepayRate);
    setCalculated({
      jpy,
      serviceFeeJpy,
      addonTotal: addonTotalJpy,
      totalJpy,
      prepayJpy,
      feeRateDisplay,
      feeSteps,
      prepayRate: (prepayRate * 100).toFixed(0)
    });
  };

  useEffect(() => { if (form.estimated_jpy) calculate(); }, [form.estimated_jpy, selectedAddons, addonCustomFees, settings, activeRule]);

  // 商品链接变化时实时识别商城标签（防抖，只做展示，不影响提交逻辑）
  useEffect(() => {
    const urlsText = urlMode === "textarea"
      ? (productUrls[0] || "").split("\n").map((s) => s.trim()).filter(Boolean).join("\n")
      : productUrls.filter((u) => u.trim()).join("\n");
    if (!urlsText.trim()) {
      setUrlTagPreview(null);
      return;
    }
    let cancelled = false;
    const timer = setTimeout(() => {
      detectPrimaryStoreTagResult(urlsText)
        .then((result) => { if (!cancelled) setUrlTagPreview(result); })
        .catch(() => { if (!cancelled) setUrlTagPreview(null); });
    }, 400);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [productUrls, urlMode]);

  const deleteImageByUrl = async (imageUrl, path = "submitOrder") => {
    if (!imageUrl) return;
    try {
      await base44.integrations.Core.DeleteFile({ imageUrl, path });
    } catch (_) {}
  };

  const deleteProductImage = async () => {
    const url = form.product_image_url;
    if (!url) return;
    setForm((f) => ({ ...f, product_image_url: "" }));
    await deleteImageByUrl(url);
  };

  const handleProductImageUpload = async (file, path) => {
    if (!file) return;
    if (form.product_image_url) {
      await deleteImageByUrl(form.product_image_url);
    }
    setUploading(true);
    try {
      const { file_url } = await base44.integrations.Core.UploadFile({ file, path });
      setForm((f) => ({ ...f, product_image_url: file_url || "" }));
    } catch (err) {
      console.error('图片上传失败:', err);
    }
    setUploading(false);
  };

  const handleNoteImageUpload = async (file, path) => {
    if (!file) return;
    setUploading(true);
    const { file_url } = await base44.integrations.Core.UploadFile({ file, path });
    setForm((f) => ({ ...f, note_image_url: file_url }));
    setUploading(false);
  };

  const handleUrlChange = (idx, val) => {
    setProductUrls((prev) => prev.map((u, i) => i === idx ? val : u));
  };

  const handleUrlKeyDown = (e, idx) => {
    if (e.key === "Enter" && e.shiftKey) {
      e.preventDefault();
      setProductUrls((prev) => [...prev.slice(0, idx + 1), "", ...prev.slice(idx + 1)]);
    }
  };

  const addUrl = () => setProductUrls((prev) => [...prev, ""]);
  const removeUrl = (idx) => setProductUrls((prev) => prev.filter((_, i) => i !== idx));

  // ── 拆单 ──
  // splitIndex = 分割线条数：0 → 1 单，1 → 2 单，2 → 3 单……
  const splitOrderCount = splitIndex + 1;
  const splitTotalAmount = parseFloat(form.estimated_jpy) || 0;
  const splitBaseAmount = Math.floor(splitTotalAmount / splitOrderCount);
  const splitPreview = Array.from({ length: splitOrderCount }, (_, i) => ({
    name: `${(form.order_name || "订单").trim()} 之${CN_NUMBERS[i] || (i + 1)}`,
    amount: i === 0 ? splitTotalAmount - splitBaseAmount * (splitOrderCount - 1) : splitBaseAmount,
  }));
  const toggleAddon = (id) => {
    setSelectedAddons((prev) => prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]);
    // Clear error when toggling off
    if (selectedAddons.includes(id)) {
      setAddonFeeErrors(prev => { const copy = { ...prev }; delete copy[id]; return copy; });
    }
  };

  const validateAddonFee = (addonId, fee) => {
    const addon = addonOptions.find(a => a.id === addonId);
    if (!addon || !addon.is_user_customizable) return null;
    
    const minFee = parseFloat(addon.fee_min) || 0;
    const maxFee = parseFloat(addon.fee_max) || Infinity;
    
    if (fee < minFee) return `${t("金额不能低于", locale)} ${minFee} ${addon.fee_currency || 'JPY'}`;
    if (maxFee > 0 && fee > maxFee) return `${t("金额不能高于", locale)} ${maxFee} ${addon.fee_currency || 'JPY'}`;
    return null;
  };

  const handleAddonFeeChange = (addonId, value) => {
    const val = parseFloat(value);
    const fee = isNaN(val) ? undefined : val;

    setAddonCustomFees(prev => ({ ...prev, [addonId]: fee }));
    
    // Validate and update errors
    const error = validateAddonFee(addonId, fee);
    setAddonFeeErrors(prev => ({
      ...prev,
      [addonId]: error
    }));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();

    // Validate all customizable addon fees
    const validationErrors = {};
    let hasErrors = false;
    selectedAddons.forEach(addonId => {
      const addon = addonOptions.find(a => a.id === addonId);
      if (addon && addon.is_user_customizable) {
        const fee = addonCustomFees[addonId] || 0;
        const error = validateAddonFee(addonId, fee);
        if (error) {
          validationErrors[addonId] = error;
          hasErrors = true;
        }
      }
    });
    
    setAddonFeeErrors(validationErrors);

    if (hasErrors) {
      toast.error(t('请修正所有自定义金额的错误', locale));
      return;
    }

    const selectedAddonObjects = selectedAddons.map((id) => {
      const addon = addonOptions.find((a) => a.id === id);
      if (!addon) return null;
      const customFee = addonCustomFees[id];
      const isCustomizable = addon.is_user_customizable;
      return {
        id: addon.id,
        service_name: addon.service_name,
        fee: addon.fee,
        fee_currency: addon.fee_currency || "JPY",
        custom_fee: isCustomizable && customFee !== undefined ? customFee : null,
      };
    }).filter(Boolean);
    
    const urlsText = urlMode === "textarea" ?
      (productUrls[0] || "").split("\n").map((s) => s.trim()).filter(Boolean).join("\n") :
      productUrls.filter((u) => u.trim()).join("\n");
    
    const isCredit = paymentMode === "credit_weekly" || paymentMode === "credit_monthly";

    // 记账下单：额度不足时直接拦下（后端会再校验一次），不降级成后付款
    if (isCredit) {
      if (!userCredit?.credit_enabled) {
        toast.error("当前账号未开启记账，请选择其他付款方式");
        return;
      }
      const available = Math.max(0, Number(userCredit.credit_balance_jpy || 0));
      const totalJpy = calculated ? Number(calculated.totalJpy) || 0 : 0;
      if (totalJpy > available) {
        toast.error(`记账可用额度不足（可用 ¥${available.toLocaleString()}），请选择其他付款方式`);
        return;
      }
    }

    // 拆单校验：每个订单至少要有 1 日元货款
    if (splitIndex > 0) {
      const totalForSplit = parseFloat(form.estimated_jpy) || 0;
      if (totalForSplit < splitIndex + 1) {
        toast.error(`货款太少，无法拆分为 ${splitIndex + 1} 个订单`);
        return;
      }
    }

    const tagResult = await detectPrimaryStoreTagResult(urlsText);

    // 根据付款模式决定预付金额
    let prepaymentAmount = 0;
    let prePayEnabled = (paymentMode === 'prepay');
    if (paymentMode === "prepay") {
      prepaymentAmount = calculated ? parseFloat(calculated.prepayJpy) : 0;
    } else if (paymentMode === "fullpay" || paymentMode === "deferred") {
      prepaymentAmount = calculated ? parseFloat(calculated.totalJpy) : 0;
    }
    // credit → 0

    // paymentMode → payment_mode 映射
    const paymentModeMap = PAYMENT_MODE_MAP;
    
    // 获取用户选择的付款方式和对应货币
    const selectedCurrency = paymentMethod?.payment_currency || "";
    try {
      const submitForm = {
            ...form,
            product_link: urlsText,
            user_email: user.email,
            user_name: user.full_name || user.email,
            // userId: user.id,
            quantity: 1,
            provider_key: paymentMethod?.provider_key,
            estimated_jpy: parseFloat(form.estimated_jpy) || 0,
            service_fee_rate: (parseFloat(settings.service_fee_rate) || 10),
            service_fee_amount: calculated ? calculated.serviceFeeJpy : null,
            service_fee_rule_id: activeRule?.id || null,
            service_fee_rule_name: activeRule?.name || null,
            service_fee_rule_version: activeRule?.version || null,
            full_payment_amount: (!prePayEnabled) ? prepaymentAmount : 0,
            prepayment_amount: prePayEnabled ? prepaymentAmount : 0,
            prepayment_currency: prePayEnabled ? selectedCurrency : "",
            payable_amount: prepaymentAmount,
            payment_currency: selectedCurrency,
            online_store_tag: tagResult.tag_label,
            online_store_tag_color: tagResult.tag_color,
            payment_method: paymentMethod?.provider_key || paymentMethod?.method_name,
            payment_mode: paymentModeMap[paymentMode] || "prepay",
            credit_cycle: isCredit ? (paymentMode === "credit_weekly" ? "weekly" : "monthly") : null,
            order_status: isCredit ? "paid" : "payment_pending",
            payment_status: isCredit ? "paid" : "awaiting_payment",
            payment_config_id: paymentMethod?.id || null,
            user_note: form.user_note || "",
            payment_rate_jpy_cny: selectedCurrency === 'CNY' ? (rates?.jpy_cny || null) : null,
            notice_key: 'order_created',
            selected_addon_ids: selectedAddons,
            selected_addons: selectedAddonObjects.map((a) => ({ id: a.id, service_name: a.service_name, fee: parseFloat(a.fee) || 0, fee_currency: a.fee_currency || "JPY" })),
            custom_addon_fee: selectedAddons
              .filter(id => {
                const addon = addonOptions.find(a => a.id === id);
                return addon?.is_user_customizable && addonCustomFees[id] !== undefined && !addonFeeErrors[id];
              })
              .map(id => ({ id, fee: addonCustomFees[id] })),
            // 拆单：分割线条数，0 = 1 单，1 = 2 单，2 = 3 单……
            split_index: splitIndex,
            show_prompt: !dontShowAgain
      };
      // 判断是否需要弹窗确认
      const shouldShowConfirm = userPreference?.confirm_order_count > 0 && userPreference?.show_prompt !== false;
      if (shouldShowConfirm) {
        // 弹窗确认，确认后才调后端
        setPendingForm(submitForm);
        setConfirmOpen(true);
      } else {
        // 直接提交（首次下单或用户选择不再提示）
        await confirmSubmitOrder(submitForm);
      }
    } catch (error) {
      toast.error(t('提交失败：', locale) + error.message);
      setSubmitting(false);
    }
  };

  // 确认提交订单（弹窗点"是"后执行）
  const confirmSubmitOrder = async (formData) => {
    const formToSubmit = formData || pendingForm;
    if (!formToSubmit) return;
    setConfirmOpen(false);
    
    // 根据 checkbox 状态更新 show_prompt
    const finalForm = { ...formToSubmit, show_prompt: !dontShowAgain };
    setDontShowAgain(false);
    setSubmitting(true);

    try {

      const res = await base44.functions.invoke('order/info/createTenantOrder', finalForm);

      const order = res?.data;
      
      if (res.data?.credit_downgraded) {
        setCreditDowngradeMsg(res.data.credit_downgraded_reason);
        setSubmitting(false);
        setTimeout(() => navigate(createPageUrl("MyOrders")), 4000);
        return;
      }

      // 记账订单：账目已直接记入记账系统，无需前往付款页
      if (formToSubmit.payment_mode === "credit") {
        setSubmitting(false);
        toast.success(t("提交成功，本单已记账，无需付款", locale));
        navigate(createPageUrl("MyOrders"));
        return;
      }

      // 后付款订单：下单阶段无需付款，货款将在支付运费时一并收取
      if (formToSubmit.payment_mode === "deferred") {
        setSubmitting(false);
        toast.success(t("提交成功，货款将在支付运费时一并支付", locale));
        navigate(createPageUrl("MyOrders"));
        return;
      }

      if (!order) {
        toast.error(t('订单创建失败：服务器未返回订单信息', locale));
        setSubmitting(false);
        return;
      }

      let paymentUrl = `/Payment?order_id=${order.id}&pm_id=${paymentMethod?.id || "other"}&pay_currency=${formToSubmit.prepayment_currency}`;

      navigate(paymentUrl);
    } catch (error) {
      toast.error(t('提交失败：', locale) + error.message);
      setSubmitting(false);
    } finally {
      setPendingForm(null);
    }
  };

  const handlePreShipmentSubmit = async () => {
    // Validate addon fees before submitting
    const validationErrors = {};
    let hasErrors = false;
    
    selectedAddons.forEach(addonId => {
      const addon = addonOptions.find(a => a.id === addonId);
      if (addon && addon.is_user_customizable) {
        const fee = addonCustomFees[addonId] || 0;
        const error = validateAddonFee(addonId, fee);
        if (error) {
          validationErrors[addonId] = error;
          hasErrors = true;
        }
      }
    });
    
    setAddonFeeErrors(validationErrors);

    if (hasErrors) {
      toast.error(t('请修正所有自定义金额的错误', locale));
      return;
    }
    
    setSubmitting(true);
    const urlsText = urlMode === "textarea" ?
      (productUrls[0] || "").split("\n").map((s) => s.trim()).filter(Boolean).join("\n") :
      productUrls.filter((u) => u.trim()).join("\n");
    const tagResult = await detectPrimaryStoreTagResult(urlsText);
    const prepaymentAmount = calculated ? parseFloat(calculated.prepayJpy) : 0;
    
    // 获取用户选择的付款方式和对应货币
    const selectedCurrencyForPre = paymentMethod?.payment_currency || "";

    try {
      const payload = {
        ...form,
        product_link: urlsText,
        user_email: user.email,
        user_name: user.full_name || user.email,
        quantity: 1,
        estimated_jpy: parseFloat(form.estimated_jpy) || 0,
        service_fee_rate: parseFloat(settings.service_fee_rate) || 10,
        service_fee_amount: calculated ? calculated.serviceFeeJpy : null,
        service_fee_rule_id: activeRule?.id || null,
        service_fee_rule_name: activeRule?.name || null,
        service_fee_rule_version: activeRule?.version || null,
        prepayment_amount: prepaymentAmount,
        prepayment_currency: selectedCurrencyForPre,
        payment_method: paymentMethod?.provider_key || paymentMethod?.method_name,
        online_store_tag: tagResult.tag_label,
        online_store_tag_color: tagResult.tag_color,
        payment_mode: PAYMENT_MODE_MAP[paymentMode] || "prepay",
        credit_cycle: paymentMode === "credit_weekly" ? "weekly" : paymentMode === "credit_monthly" ? "monthly" : null,
        order_status: PAYMENT_MODE_MAP[paymentMode] === "credit" ? "paid" : "payment_pending",
        payment_status: PAYMENT_MODE_MAP[paymentMode] === "credit" ? "paid" : "awaiting_payment",
        user_note: form.user_note || "",
        note_image_url: form.note_image_url || "",
        selected_addon_ids: selectedAddons,
        selected_addons: selectedAddons.map(id => {
          const addon = addonOptions.find(a => a.id === id);
          if (!addon) return null;
          const customFee = addonCustomFees[id];
          const isCustomizable = addon.is_user_customizable;
          const fee = isCustomizable && customFee !== undefined ? customFee : parseFloat(addon.fee) || 0;
          return { id: addon.id, name: addon.name, fee, fee_currency: addon.fee_currency || "JPY" };
        }).filter(Boolean),
        custom_addon_fee: selectedAddons
          .filter(id => {
            const addon = addonOptions.find(a => a.id === id);
            return addon?.is_user_customizable && addonCustomFees[id] !== undefined && !addonFeeErrors[id];
          })
          .map(id => ({ id, fee: addonCustomFees[id] })),
      };

      const res = await base44.functions.invoke('order/info/createTenantOrder', payload);
      setSubmitting(false);

      if (res.data?.error) {
        toast.error(t('提交失败：', locale) + res.data.error);
        return;
      }

      if (res.data?.id) {
        // createPageUrl 只接受页面名，查询参数必须自己拼（否则预出货页拿不到 order_id 会一直「加载中」）
        navigate(`${createPageUrl("PreShipmentForm")}?order_id=${res.data.id}`);
      } else {
        toast.error(t('订单创建失败：服务器未返回订单信息', locale));
      }
    } catch (error) {
      toast.error(t('提交失败：', locale) + error.message);
      console.error(error)
      setSubmitting(false);
    }
  };

  // 记账可用额度是否不够：不够时提交按钮置灰（后端 applyCreditBilling 还会再校验一次）
  // 开启预付款时按预付款金额（如 80%）占用额度，与后端 creditAmountOf 口径一致
  const isCreditMode = paymentMode === "credit_weekly" || paymentMode === "credit_monthly";
  const creditAvailableJpy = Math.max(0, Number(userCredit?.credit_balance_jpy || 0));
  const creditBillingJpy = settings.prepay_enabled
    ? Number(calculated?.prepayJpy || 0)
    : Number(calculated?.totalJpy || 0);
  const creditInsufficient = isCreditMode && creditBillingJpy > creditAvailableJpy;

  // 预付款是「付款时机」的一种，只有当前选的是预付款时才引导走预出货；
  // 后付款不需要当下付款，不显示预出货入口（预出货会强制官方拼邮 + 预付运费，与后付款语义冲突）
  const isPrepayMode = !!settings.prepay_enabled && paymentMode === "prepay";
  const needsPayMethodNow = !isCreditMode && paymentMode !== "deferred";

  return (
    <div className="max-w-8xl mx-auto space-y-6">
      <div>
        <h1 className="text-xl font-bold text-gray-900">{t("提交购买需求", locale)}</h1>
        <p className="text-sm text-gray-500 mt-1">{t("填写您想购买的日本商品信息，我们将为您代购", locale)}</p>
      </div>

      {creditDowngradeMsg && (
        <Alert className="border-orange-300 bg-orange-50">
          <AlertTriangle className="w-4 h-4 text-orange-600" />
          <AlertDescription className="text-orange-800 text-sm font-medium">
            {creditDowngradeMsg}
            <p className="text-xs mt-1 font-normal text-orange-700">{t("正在跳转到订单列表…", locale)}</p>
          </AlertDescription>
        </Alert>
      )}

      {settings.prepay_enabled && (
        <Alert className="border-blue-200 bg-blue-50">
          <Info className="w-4 h-4 text-blue-600" />
          <AlertDescription className="text-blue-800 text-sm">
            {t("预付款 = (日元货款总价 + 服务费 + 增值费用) ×", locale)} {(() => { const p = parseFloat(settings.prepay_rate); return (isNaN(p) || p <= 0 || p > 100) ? Math.round(DEFAULT_PREPAY_RATE * 100) : p; })()}%{t("。订单确认后可补款或抵扣余额。", locale)}
          </AlertDescription>
        </Alert>
      )}

      <form onSubmit={handleSubmit} className="space-y-5 lg:space-y-0 lg:grid lg:grid-cols-2 lg:gap-5">
        {/* 商品信息卡片 - 左侧 */}
        <div>
        <Card className="border-gray-200 h-full">
          <CardHeader className="pb-3 border-b border-gray-100">
            <CardTitle className="text-sm font-semibold text-gray-700">{t("商品信息", locale)}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4 pt-4">
            {/* 商品链接 */}
            <div>
              <div className="flex items-center justify-between mb-1">
                <div className="flex items-center gap-1.5">
                  <Label className="text-sm font-medium">
                    <span className="text-red-500">*</span> {t("商品链接", locale)}
                  </Label>
                  <div className="group relative">
                    <HelpCircle className="w-3.5 h-3.5 text-gray-400 hover:text-gray-600 cursor-help" />
                    <div className="invisible group-hover:visible absolute left-0 top-full mt-1 bg-gray-800 text-white text-xs rounded-lg px-3 py-2 w-56 z-10 pointer-events-none whitespace-normal">
                      {settings.product_url_tips || t("输入日本商城的商品链接，支持多个链接", locale)}
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => {
                      if (urlMode === "multi") {
                        setUrlMode("textarea");
                        setProductUrls([productUrls.filter((u) => u.trim()).join("\n")]);
                      } else {
                        setUrlMode("multi");
                        const lines = (productUrls[0] || "").split("\n").map((s) => s.trim()).filter(Boolean);
                        setProductUrls(lines.length > 0 ? lines : [""]);
                      }
                    }}
                    className="text-xs text-blue-500 hover:text-blue-700 font-medium"
                  >
                    {urlMode === "multi" ? t("切换文本框", locale) : t("切换分行", locale)}
                  </button>
                </div>
              </div>

              {urlMode === "textarea" ? (
                <div>
                  <Textarea
                    placeholder={t("https://www.amazon.co.jp/...（必填）", locale)}
                    value={productUrls[0] || ""}
                    onChange={(e) => setProductUrls([e.target.value])}
                    className={`mt-1 text-sm font-mono ${!(productUrls[0] || "").trim() ? "border-red-400 placeholder:text-red-400 focus-visible:ring-red-300" : ""}`}
                    rows={3}
                  />
                 </div>
              ) : (
                <div className="mt-1 space-y-2">
                  {productUrls.map((url, idx) => (
                    <div key={idx} className="flex items-center gap-2">
                      <Input
                        placeholder={t("https://www.amazon.co.jp/...（必填）", locale)}
                        value={url}
                        onChange={(e) => handleUrlChange(idx, e.target.value)}
                        onKeyDown={(e) => handleUrlKeyDown(e, idx)}
                        className={`flex-1 text-sm ${idx === 0 && !url.trim() ? "border-red-400 placeholder:text-red-400 focus-visible:ring-red-300" : ""}`}
                      />
                      {productUrls.length > 1 && (
                        <button type="button" onClick={() => removeUrl(idx)} className="text-gray-400 hover:text-red-500">
                          <X className="w-4 h-4" />
                        </button>
                      )}
                      {idx === productUrls.length - 1 && (
                        <button type="button" onClick={addUrl} className="text-gray-400 hover:text-blue-600">
                          <Plus className="w-4 h-4" />
                        </button>
                      )}
                     </div>
                  ))}
                </div>
              )}
              {urlTagPreview && (
                <div className="mt-1.5 flex items-center gap-1.5">
                  <span className="text-xs text-gray-400">{t("识别为", locale)}：</span>
                  <Badge className={`text-xs ${urlTagPreview.tag_color}`}>{urlTagPreview.tag_label}</Badge>
                </div>
              )}
              <p className="text-xs text-gray-400 mt-1.5">{t("Shift+Enter 添加下一条", locale)}</p>
            </div>

            {/* 订单名称和价格 - 并排显示 */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div>
                <div className="flex items-center justify-between">
                  <Label className="text-sm font-medium">
                    <span className="text-red-500">*</span> {t("订单名称", locale)}
                  </Label>
                  {['true', '1'].includes(String(settings.allow_order_split || '').toLowerCase()) && (
                    <button
                      type="button"
                      onClick={() => setSplitIndex((n) => Math.min(n + 1, 9))}
                      title="拆成多个订单：点一次加一条分割线（1 条 = 2 单，2 条 = 3 单）"
                      className="text-xs text-indigo-500 hover:text-indigo-700 font-medium flex items-center gap-1"
                    >
                      <Scissors className="w-3.5 h-3.5" />
                      拆单{splitIndex > 0 ? `（${splitOrderCount} 单）` : ""}
                    </button>
                  )}
                </div>
                <Input
                  placeholder={t("方便辨认的名字（必填）", locale)}
                  required
                  value={form.order_name}
                  onChange={(e) => setForm((f) => ({ ...f, order_name: e.target.value }))}
                  className={`mt-1 text-sm ${!form.order_name ? "border-red-400 placeholder:text-red-400 focus-visible:ring-red-300" : ""}`}
                />
              </div>
              <div>
                <Label className="text-sm font-medium">
                  <span className="text-red-500">*</span> {t("日元货款 (¥)", locale)}
                </Label>
                <Input
                  type="text"
                  inputMode="numeric"
                  placeholder={t("15000（必填）", locale)}
                  required
                  value={form.estimated_jpy}
                  onChange={(e) => {
                    const val = e.target.value.replace(/[^\d]/g, '');
                    setForm((f) => ({ ...f, estimated_jpy: val }));
                  }}
                  className={`mt-1 text-sm ${!form.estimated_jpy ? "border-red-400 placeholder:text-red-400 focus-visible:ring-red-300" : ""}`}
                />
              </div>
            </div>

            {/* 拆单预览：分割线 + 自动命名的多个订单 */}
            {splitIndex > 0 && (
              <div className="rounded-lg border border-indigo-200 bg-indigo-50/60 p-3 space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-indigo-700">
                    将创建 {splitOrderCount} 个订单，货款合计 ¥{splitTotalAmount.toLocaleString()} 平分
                  </span>
                  <button
                    type="button"
                    onClick={() => setSplitIndex(0)}
                    className="text-[11px] text-gray-400 hover:text-gray-600 underline"
                  >
                    取消拆单
                  </button>
                </div>
                {splitPreview.map((item, i) => (
                  <div key={i}>
                    {i > 0 && (
                      <div className="flex items-center gap-2 py-1.5">
                        <span className="flex-1 border-t-2 border-dashed border-indigo-300" />
                        <span className="text-[11px] text-indigo-500 whitespace-nowrap">拆单分割线</span>
                        <span className="flex-1 border-t-2 border-dashed border-indigo-300" />
                        {i === splitPreview.length - 1 && (
                          <button
                            type="button"
                            onClick={() => setSplitIndex((n) => Math.max(0, n - 1))}
                            className="text-gray-400 hover:text-red-500"
                            title="删除该分割线"
                          >
                            <X className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    )}
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-gray-700">
                        第 {i + 1} 单：<span className="font-medium">{item.name}</span>
                      </span>
                      <span className="font-mono text-gray-600">¥{item.amount.toLocaleString()}</span>
                    </div>
                  </div>
                ))}
                <p className="text-[11px] text-indigo-400">
                  货款平均分到每个订单，除不尽的余数补到第 1 单；付款仍在第 1 单支付，子订单共用该付款记录
                </p>
              </div>
            )}

            <div style={{ display: 'none' }}>
              <Label className="text-sm font-medium">{t("商品描述 / 规格", locale)}</Label>
              <Textarea 
                placeholder={t("数量、颜色、尺码等（可选）", locale)} 
                value={form.product_description}
                onChange={(e) => setForm((f) => ({ ...f, product_description: e.target.value }))}
                className="mt-1 text-sm" 
                rows={2} 
              />
            </div>

            {/* 增值服务 - 高亮可折叠（与通知发货弹窗保持一致的视觉） */}
            {(pageDataLoading || addonOptions.length > 0) && canSelectOrderAddons && (
              <Collapsible open={addonsOpen} onOpenChange={setAddonsOpen}>
                <div>
                  <CollapsibleTrigger asChild>
                    <button
                      type="button"
                      className={`w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg border text-sm transition-colors ${
                        selectedAddons.length > 0
                          ? "border-yellow-400 bg-yellow-50 hover:bg-yellow-100"
                          : "border-gray-200 bg-white hover:border-blue-300 hover:bg-gray-50"
                      }`}
                    >
                      <div className="flex items-center gap-2 min-w-0 flex-wrap">
                        <Star className="w-4 h-4 text-yellow-500 flex-shrink-0" />
                        <span className="font-medium text-gray-800">{t("增值服务（可选）", locale)}</span>
                        {!pageDataLoading && selectedAddons.length > 0 ? (
                          <span className="inline-flex items-center px-1.5 py-0.5 rounded-full bg-yellow-200 text-yellow-800 border border-yellow-300 text-[11px] font-medium">
                            已选 {selectedAddons.length} 项
                          </span>
                        ) : (
                          <span className="text-xs text-gray-400">如加固包装、拍照验货，按需勾选</span>
                        )}
                      </div>
                      <ChevronDown className={`w-4 h-4 text-gray-400 flex-shrink-0 transition-transform ${addonsOpen ? 'rotate-180' : ''}`} />
                    </button>
                  </CollapsibleTrigger>
                  <CollapsibleContent className="mt-2">
                    {pageDataLoading ? (
                      <div className="space-y-2">
                        {[1, 2, 3].map(i => (
                          <div key={i} className="h-16 rounded-lg border border-gray-100 bg-gray-50 animate-pulse" />
                        ))}
                      </div>
                    ) : (
                    <div className="space-y-2 max-h-[280px] overflow-y-auto">
                      {addonOptions.map((opt) => {
                        const isSelected = selectedAddons.includes(opt.id);
                        const isCustomizable = opt.is_user_customizable;
                        const customFee = addonCustomFees[opt.id];
                        const effectiveFee = isCustomizable && customFee !== undefined ? customFee : parseFloat(opt.fee) || 0;
                        const feeCur = opt.fee_currency || "JPY";
                        return (
                          <div key={opt.id} className={`rounded-lg border p-2.5 transition-colors ${isSelected ? "border-yellow-400 bg-yellow-50" : "border-gray-200"}`}>
                            <label className="flex items-start gap-3 cursor-pointer">
                              <Checkbox
                                checked={isSelected}
                                onCheckedChange={() => toggleAddon(opt.id)}
                                className="mt-0.5"
                              />
                              <div className="flex-1">
                                <div className="flex items-center justify-between gap-2 flex-wrap mb-1">
                                  <span className="text-sm font-medium text-gray-800">{opt.service_name}</span>
                                  <span className="text-sm text-red-600 font-semibold">
                                    +{feeCur} {feeCur === "JPY" ? Math.round(effectiveFee) : effectiveFee}
                                  </span>
                                </div>
                                {opt.user_description && <p className="text-xs text-gray-500 mt-0.5">{t(opt.user_description, locale)}</p>}
                                {isCustomizable && isSelected && (
                                  <div className="mt-2 space-y-1.5">
                                    <div className="flex items-center gap-2">
                                      <Label className="text-xs text-gray-600">{t("自定义金额", locale)} ({opt.fee_min || 0} - {opt.fee_max || '∞'} {feeCur})</Label>
                                      <Input
                                        type="number"
                                        min={opt.fee_min || 0}
                                        max={opt.fee_max || undefined}
                                        step="1"
                                        placeholder={opt.fee_min || "0"}
                                        value={customFee !== undefined ? customFee : ""}
                                        onChange={(e) => handleAddonFeeChange(opt.id, e.target.value)}
                                        className={`h-7 text-xs w-32 ${
                                          addonFeeErrors[opt.id] ? "border-red-500 focus-visible:ring-red-500" : ""
                                        }`}
                                      />
                                    </div>
                                    {addonFeeErrors[opt.id] && (
                                      <p className="text-xs text-red-600 flex items-center gap-1">
                                        <AlertTriangle className="w-3 h-3" />
                                        {addonFeeErrors[opt.id]}
                                      </p>
                                    )}
                                  </div>
                                )}
                              </div>
                            </label>
                          </div>
                        );
                      })}
                    </div>
                    )}
                  </CollapsibleContent>
                </div>
              </Collapsible>
            )}

            {/* 图片上传 */}
            <div className="border-t border-gray-100 pt-3">
              <ImageUploader
                value={form.product_image_url}
                onChange={(fileOrUrl) => {
                  if (typeof fileOrUrl === "string") {
                    setForm((f) => ({ ...f, product_image_url: fileOrUrl }));
                  } else {
                    handleProductImageUpload(fileOrUrl, 'submitOrder');
                  }
                }}
                onDelete={deleteProductImage}
                uploading={uploading}
                label={t("商品图片（可选）", locale)}
                id="product-image-input"
              />
            </div>

            {/* 备注 */}
            <div className="border-t border-gray-100 pt-3">
              <Label className="text-sm font-medium mb-2 block">{t("备注（可选）", locale)}</Label>
              <Textarea 
                placeholder={t("其他特殊说明...", locale)} 
                value={form.user_note}
                onChange={(e) => setForm((f) => ({ ...f, user_note: e.target.value }))}
                rows={2}
                className="text-sm"
              />
            </div>
          </CardContent>
        </Card>
        </div>

        {/* 右侧 - 费用、付款、提交 */}
        <Card className="border-gray-200 h-full">
        <CardHeader className="pb-3 border-b border-gray-100">
          <CardTitle className="text-sm font-semibold text-gray-700">{t("费用与付款", locale)}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-5 pt-4">
        {/* 费用估算 - 智能显示 */}
        <FeeCalculator calculated={calculated} settings={settings} paymentMode={paymentMode} />

        {/* 付款方式 */}
        {pageDataLoading ? (
          <div className="space-y-3">
            <div className="text-sm font-semibold text-gray-700">付款方式</div>
            <div className="grid grid-cols-2 gap-2">
              <div className="h-11 rounded-lg border-2 border-gray-100 bg-gray-50 animate-pulse" />
              <div className="h-11 rounded-lg border-2 border-gray-100 bg-gray-50 animate-pulse" />
            </div>
          </div>
        ) : (
        <PaymentSection
          paymentMode={paymentMode}
          setPaymentMode={setPaymentMode}
          paymentMethod={paymentMethod}
          setPaymentMethod={setPaymentMethod}
          paymentMethods={paymentMethods}
          settings={settings}
          canPrePay={canPrePay}
          canFullPay={canFullPay}
          userCredit={userCredit}
          calculated={calculated}
        />
        )}

        {/* 提交按钮 */}
        {canSubmitOrder && (
          <div className="space-y-2">
            {settings.pre_shipment_enabled && paymentMode !== "deferred" && (
            <Button
              type="button"
              variant="outline"
              className="w-full border-purple-300 text-purple-700 hover:bg-purple-50"
              disabled={submitting || !form.order_name || !form.estimated_jpy || (needsPayMethodNow && !paymentMethod) || creditInsufficient || !(productUrls.some(u => u.trim()))}
              onClick={handlePreShipmentSubmit}
            >
              <Truck className="w-4 h-4 mr-2" />
              {t("填写预出货信息", locale)}
            </Button>
            )}
            <Button
              type="submit"
              disabled={submitting || isPrepayMode || !form.order_name || !form.estimated_jpy || (needsPayMethodNow && !paymentMethod) || creditInsufficient || !(productUrls.some(u => u.trim()))}
              className="w-full bg-red-600 hover:bg-red-700"
            >
              <ShoppingBag className="w-4 h-4 mr-2" />
              {submitting ? t("提交中...", locale) : (
                paymentMode === "credit_weekly" || paymentMode === "credit_monthly" ? t("提交需求（记账）", locale) :
                paymentMode === "deferred" ? t("提交需求（后付款）", locale) : t("提交并前往付款", locale)
              )}
            </Button>
            {isPrepayMode && (
              <p className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
                已开启预付款：请点上方「填写预出货信息」提交，货款与预估运费一并支付。
              </p>
            )}
          </div>
        )}
        {!canSubmitOrder && (
          <Button type="button" disabled className="w-full bg-gray-400">
            <Lock className="w-4 h-4 mr-2" />
            {t("您没有权限提交购买需求", locale)}
          </Button>
        )}
        </CardContent>
        </Card>

        {/* 确认提交订单弹窗 */}
        <ConfirmDialog
          open={confirmOpen}
          onOpenChange={setConfirmOpen}
          title={t("是否提交订单？", locale)}
          description={t("请确认商品信息无误，提交后将进入付款流程。", locale)}
          confirmText={submitting ? t("提交中...", locale) : t("是", locale)}
          cancelText={t("否", locale)}
          onConfirm={(e) => { e.preventDefault(); confirmSubmitOrder(); }}
          confirmDisabled={submitting}
          cancelDisabled={submitting}
          confirmClassName="bg-red-600 hover:bg-red-700 text-white"
          checkboxLabel={t("以后不再提示", locale)}
          checkboxChecked={dontShowAgain}
          onCheckboxChange={setDontShowAgain}
        />
      </form>
    </div>
  );
}