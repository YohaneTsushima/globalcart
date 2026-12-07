import { useState, useEffect, useRef } from "react";
import { base44 } from "@/api/base44Client";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Package, Ticket } from "lucide-react";
import AdminTicketOrders from "@/pages/AdminTicketOrders";
import { orderRegistry } from "@/lib/orderRegistry";
import { Search, RefreshCw, Filter, ChevronUp, ChevronDown, ChevronsUpDown, Trash2, AlertCircle, Layers, Send, LayoutList, Archive, ArchiveRestore, Scissors, X, Loader2, Truck, ShoppingCart, CreditCard, PackageCheck, ClipboardCheck } from "lucide-react";
import DateRangeFilter from "@/components/orders/DateRangeFilter";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Checkbox } from "@/components/ui/checkbox";
import AdminOrderEditModal from "@/components/admin/AdminOrderEditModal";
import OrderDetailPanel from "@/components/orders/OrderDetailPanel";
import SplitRequestReviewDialog from "@/components/orders/SplitRequestReviewDialog";
import PreShipmentBadge from "@/components/admin/PreShipmentBadge";
import ColumnCustomizer from "@/components/orders/ColumnCustomizer";
import ShippingPoolDetailModal from "@/components/shippingpool/ShippingPoolDetailModal";
import { matchStoreTagResult } from "@/lib/onlineStoreTag";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { usePermissions } from "@/hooks/usePermissions";
import { usePageSize } from "@/hooks/usePageSize";
import PaginationBar from "@/components/common/PaginationBar";
import { MOCK_ADMIN_ORDERS_DATA } from "@/mock/adminOrdersMock";
import { updateOrder, updateTenantOrder } from "@/lib/tenantApi";
import ConfirmDialog from "@/components/common/ConfirmDialog";
import { toast } from "sonner";
import { persistentToastError } from "@/lib/toastUtils.jsx";
import { AlertDialog, AlertDialogContent, AlertDialogHeader, AlertDialogTitle, AlertDialogDescription, AlertDialogFooter, AlertDialogAction } from "@/components/ui/alert-dialog";

const STORAGE_KEY = "admin_orders_columns";

const ALL_STATUSES = [
  { v: "pending_confirmation", l: "后付款待确认" },
  { v: "payment_pending", l: "待付款" },
  { v: "awaiting_payment_confirmation", l: "待付款确认" },
  { v: "paid", l: "已付款" },
  { v: "pending_purchase", l: "待下单" },
  { v: "purchased", l: "已下单" },
  { v: "in_warehouse", l: "已入库" },
  { v: "notified_shipment", l: "已通知出货" },
  { v: "notified_shipment_fee_pending", l: "待出货待付运费" },
  { v: "notified_shipment_fee_paid", l: "待出货已付运费" },
  { v: "shipping_fee_pending", l: "待付运费" },
  { v: "ready_to_ship", l: "准备发货" },
  { v: "shipped", l: "已发出" },
  { v: "transited", l: "已向中转地发货" },
  { v: "transit_forwarded", l: "中转地已发货" },
  { v: "transit_arrived", l: "中转地已收货" },
  { v: "awaiting_forwarded_notified", l: "等待中转地确认" },
  { v: "forwarded_notified", l: "已申请中转地发货" },
  { v: "delivered", l: "已收货" },
  { v: "cancelled", l: "已取消" },
];

export default function AdminOrders() {
  const { user } = useCurrentUser();
  const { can, isAdmin } = usePermissions();
  const canEditOrder = isAdmin || can("order:edit_order");
  const canPlaceOrder = isAdmin || can("order:place_order");
  const canWarehouseIn = isAdmin || can("order:warehouse_in");
  const canArchiveOrder = isAdmin || can("order:archive_order");
  
  // 获取实物订单控制器（必须在所有 useState 之前）
  const physicalController = orderRegistry.get('physical');
  
  // 读取 URL 参数自动切换 tab
  const urlParams = new URLSearchParams(window.location.search);
  const initialTab = urlParams.get('tab') === 'ticket' ? 'ticket' : 'physical';
  const [activeTab, setActiveTab] = useState(initialTab);
  
  const [orders, setOrders] = useState([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [selectedOrder, setSelectedOrder] = useState(null);
  // 点击订单默认打开 OrderDetailPanel（与用户端一致）；此开关再叠一层管理员操作面板
  const [showAdminEdit, setShowAdminEdit] = useState(false);
  const [selectedIds, setSelectedIds] = useState([]);
  const [bulkStatus, setBulkStatus] = useState("");
  const [bulkUpdating, setBulkUpdating] = useState(false);
  const [bulkActionLabel, setBulkActionLabel] = useState("");
  const [columns, setColumns] = useState(() => physicalController.loadColumns());

  const [sortKey, setSortKey] = useState(null);
  const [sortDir, setSortDir] = useState("asc");
  const [groupBy, setGroupBy] = useState("none");
  const [collapsedGroups, setCollapsedGroups] = useState({});
  const [storeTagRules, setStoreTagRules] = useState([]);

  const [itemSizeTemplates, setItemSizeTemplates] = useState([]);
  const [pendingEditRequests, setPendingEditRequests] = useState([]);
  const [splitRequests, setSplitRequests] = useState([]);
  const [reviewSplitRequest, setReviewSplitRequest] = useState(null);
  const [userProfileMap, setUserProfileMap] = useState({});
  const [shippingPools, setShippingPools] = useState([]);
  const [shippingMethods, setShippingMethods] = useState([]);
  const [boxTemplates, setBoxTemplates] = useState([]);
  const [transitLocations, setTransitLocations] = useState([]);
  const [transitShippingMethods, setTransitShippingMethods] = useState([]);
  const [defaultPackingFeeSingle, setDefaultPackingFeeSingle] = useState(0);
  const [defaultPackingFeeConsolidation, setDefaultPackingFeeConsolidation] = useState(0);
  const [selectedPool, setSelectedPool] = useState(null);
  const [showArchived, setShowArchived] = useState(false);
  const { pageSize, setPageSize, currentPage, setCurrentPage, resetPage, PAGE_SIZES } = usePageSize("admin_orders_page_size", 20);
  const fetchingRef = useRef(false);
  const searchTimerRef = useRef(null);
  const isInitialized = useRef(false);
  // 额外筛选条件
  const [storeTagFilter, setStoreTagFilter] = useState("all");
  const [weightFilter, setWeightFilter] = useState("all"); // "all" | "0-100" | "100-500" | "500-1000" | "1000+"
  const [itemSizeFilter, setItemSizeFilter] = useState("all");
  const [replyFilter, setReplyFilter] = useState("all"); // "all" | "unread" | "has_message" | "no_message"
  const [dateRangeFilter, setDateRangeFilter] = useState(null); // { field, from, to }

  const [showFullpaySettlement, setShowFullpaySettlement] = useState(false);
  const [selectedFullpayOrder, setSelectedFullpayOrder] = useState(null);
  const [settlementData, setSettlementData] = useState(null);
  const [actualWeight, setActualWeight] = useState("");
  const [isProcessing, setIsProcessing] = useState(false);
  const [bulkErrors, setBulkErrors] = useState([]);
  const [showBulkErrors, setShowBulkErrors] = useState(false);
  const [pendingBulkAction, setPendingBulkAction] = useState(null);

  const fetchOrders = async (overridePage) => {
    if (fetchingRef.current) return;
    fetchingRef.current = true;
    setLoading(true);
    try {
      const skipPagination = groupBy !== "none";
      const r = await base44.functions.invoke('admin/orders/getAdminOrdersPage', {
        ...(skipPagination ? {} : { page: overridePage ?? currentPage, pageSize }),
        search,
        statusFilter,
        storeTagFilter,
        weightFilter,
        itemSizeFilter,
        replyFilter,
        dateField: dateRangeFilter?.field || undefined,
        dateFrom: dateRangeFilter?.from || undefined,
        dateTo: dateRangeFilter?.to || undefined,
        showArchived,
        sortKey: sortKey || undefined,
        sortDir: sortDir || undefined,
        groupBy,
      });
      const d = r.data || {};
      const data = d.orders || [];
      setOrders(data);
      if (!skipPagination) setTotal(d.total || 0);
      setStoreTagRules(d.store_tag_rules || []);
      setItemSizeTemplates(d.item_size_templates || []);
      setPendingEditRequests(d.pending_edit_requests || []);
      setUserProfileMap(d.user_profile_map || {});
      setShippingPools(d.shipping_pools || []);
      setShippingMethods(d.shipping_methods || []);
      setBoxTemplates(d.box_templates || []);
      setTransitLocations(d.transit_locations || []);
      setTransitShippingMethods(d.transit_shipping_methods || []);
      setDefaultPackingFeeSingle(d.default_packing_fee_single || 0);
      setDefaultPackingFeeConsolidation(d.default_packing_fee_consolidation || 0);

      // 入库后拆单：待审核申请（用于在订单行上显示审核入口）
      try {
        const sr = await base44.functions.invoke('order/split/listPending');
        setSplitRequests(sr?.data || []);
      } catch (_) {
        setSplitRequests([]);
      }
    } catch (err) {
      console.warn('[AdminOrders] API 请求失败，使用 Mock 数据:', err.message);
      localStorage.removeItem(STORAGE_KEY);
      setColumns(physicalController.getColumnConfig().map(c => ({ ...c, visible: c.defaultVisible })));
      const mock = MOCK_ADMIN_ORDERS_DATA;
      // setOrders(mock.orders);
      // setStoreTagRules(mock.storeTagRules);
      // setItemSizeTemplates(mock.itemSizeTemplates);
      // setPendingEditRequests(mock.pendingEditRequests);
      // setUserProfileMap(mock.userProfileMap);
      // setShippingPools(mock.shippingPools);
      // setShippingMethods(mock.shippingMethods);
      // setBoxTemplates(mock.boxTemplates);
      // setTransitLocations(mock.transitLocations);
      // setTransitShippingMethods(mock.transitShippingMethods);
      // setDefaultPackingFeeSingle(mock.defaultPackingFeeSingle);
      // setDefaultPackingFeeConsolidation(mock.defaultPackingFeeConsolidation);
    } finally {
      fetchingRef.current = false;
      isInitialized.current = true;
      setLoading(false);
    }
  };

  // 首次加载
  useEffect(() => {
    if (!user) return;
    fetchOrders();
  }, [user]);

  // 筛选/排序/groupBy 变化 → 重置页码并拉取
  useEffect(() => {
    if (!isInitialized.current) return;
    resetPage();
    fetchOrders(1);
  }, [statusFilter, storeTagFilter, weightFilter, itemSizeFilter, replyFilter, dateRangeFilter, showArchived, sortKey, sortDir, groupBy]);

  // 搜索防抖 → 400ms 后拉取
  useEffect(() => {
    if (!isInitialized.current) return;
    clearTimeout(searchTimerRef.current);
    searchTimerRef.current = setTimeout(() => {
      resetPage();
      fetchOrders(1);
    }, 400);
    return () => clearTimeout(searchTimerRef.current);
  }, [search]);

  // 分页变化 → 拉取
  useEffect(() => {
    if (!isInitialized.current) return;
    fetchOrders();
  }, [currentPage, pageSize]);

  if (user && !isAdmin && !can("order:update")) {
    return <div className="text-center py-8 text-red-600">无访问权限</div>;
  }

  const handleColumnsChange = (newCols) => {
    setColumns(newCols);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(newCols.map(c => ({
      key: c.key,
      visible: c.visible,
      ...(c.imageWidth ? { imageWidth: c.imageWidth } : {}),
      ...(c.showActual !== undefined ? { showActual: c.showActual } : {}),
      ...(c.showActualOnly !== undefined ? { showActualOnly: c.showActualOnly } : {}),
    }))));
  };

  const getStatusLabel = (status) => {
    const found = ALL_STATUSES.find(item => item.v === status);
    return found ? found.l : "未知状态";
  };

  const handleSort = (key) => {
    if (sortKey === key) {
      setSortDir(d => d === "asc" ? "desc" : "asc");
    } else {
      setSortKey(key);
      setSortDir("asc");
    }
  };

  const handleArchiveOrder = async (order) => {
    await base44.functions.invoke('updateTenantOrder', { order_id: order.id, is_archived: true, archived_at: new Date().toISOString() });
    fetchOrders();
  };

  const handleUnarchiveOrder = async (order) => {
    await base44.functions.invoke('updateTenantOrder', { order_id: order.id, is_archived: false, archived_at: "" });
    fetchOrders();
  };

  const handleDeleteOrder = async (order) => {
    if (!window.confirm(`确认永久删除订单"${order.product_name}"？此操作不可撤销。`)) return;
    await base44.functions.invoke('mutateTenantEntity', { entity: 'Order', action: 'delete', id: order.id });
    fetchOrders();
  };

  // 后端已分页/排序，orders 即当前页数据
  const filtered = orders;
  const visibleCols = columns.filter(c => c.visible);

  const toggleSelect = (id, orderNumber) => {
    setSelectedIds(prev => {
      const exists = prev.some(item => item.id === id);
      if (exists) {
        return prev.filter(item => item.id !== id);
      } else {
        return [...prev, { id: id, order_number: orderNumber }];
      }
    });
  };

  // 整组勾选（拆单组 / 拼邮池组）
  const toggleGroupSelect = (groupOrders) => {
    const selectableList = groupOrders.filter(o =>
      o.order_status !== "shipped" && o.order_status !== "cancelled" && o.order_status !== "payment_pending");
    if (selectableList.length === 0) return;

    const ids = selectableList.map(o => o.id);
    const allSelected = ids.every(id => selectedIds.some(item => item.id === id));
    if (allSelected) {
      setSelectedIds(prev => prev.filter(item => !ids.includes(item.id)));
    } else {
      setSelectedIds(prev => {
        const existing = new Set(prev.map(item => item.id));
        return [...prev, ...selectableList
          .filter(o => !existing.has(o.id))
          .map(o => ({ id: o.id, order_number: o.order_number }))];
      });
    }
  };

  const toggleAll = () => {
    const eligible = orders.filter(o => o.order_status !== "shipped" && o.order_status !== "cancelled" && o.order_status !== "payment_pending");
    const allSelected = eligible.length > 0 && eligible.every(o => selectedIds.some(item => item.id === o.id));
    if (allSelected) {
      setSelectedIds([]);
    } else {
      setSelectedIds(eligible.map(o => ({ id: o.id, order_number: o.order_number })));
    }
  };

  const handleBulkUpdate = async () => {

    toast.error('避免业务逻辑异常，该功能暂停使用');
    return;

    if (!bulkStatus || selectedIds.length === 0) return;
    setBulkUpdating(true);
    // await Promise.all(selectedIds.map(id =>
    //   base44.functions.invoke('updateTenantOrder', { order_id: id, order_status: bulkStatus })
    // ));
    let payload = selectedIds.map(i => { return { id: i, data: { status: bulkStatus }}; });
   
    const res = await base44.functions.invoke('order/info/forceUpdate', payload);

    const innerCode = res?.data?.code;
    if (innerCode === 200) {
      toast.success(`批量更新为成功，状态为  ${getStatusLabel(bulkStatus)} `);
    } else {
      const errors = res?.data?.errorInfo?.errors || [];
      if (errors.length > 0) {
        setBulkErrors(errors.map(e => e.errorMessage));
        setShowBulkErrors(true);
      } else {
        persistentToastError(res?.data?.message || "操作失败");
      }
    }

    fetchOrders();
    setBulkUpdating(false);
    setSelectedIds([]);
    setBulkStatus("");
    fetchOrders();
  };

  // Bulk quick actions: compute shared status of selected orders
  const selectedOrders = orders.filter(o => selectedIds.some(selected => selected.id === o.id));
  const uniqueSelectedStatuses = [...new Set(selectedOrders.map(o => o.order_status))];
  const sharedStatus = uniqueSelectedStatuses.length === 1 ? uniqueSelectedStatuses[0] : null;

  // 批量操作包装函数
  const withBulkLabel = async (label, fn) => {
    setBulkActionLabel(label);
    setBulkUpdating(true);
    try {
      await fn();
    } finally {
      setBulkUpdating(false);
      setBulkActionLabel("");
    }
  };

  // 按状态分组的订单（用于分色批量操作条）
  const pendingPurchaseOrders = orders.filter(o => ["paid", "pending_purchase"].includes(o.order_status));
  const awaitingConfirmOrders = orders.filter(o => o.order_status === "awaiting_payment_confirmation");
  const purchasedOrders = orders.filter(o => o.order_status === "purchased");
  const inWarehouseOrders = orders.filter(o => o.order_status === "in_warehouse");
  const readyToShipOrders = orders.filter(o => o.order_status === "ready_to_ship");
  const shippedOrders = orders.filter(o => o.order_status === "shipped");
  const deliveredOrders = canArchiveOrder ? orders.filter(o => o.order_status === "delivered" && !o.is_archived) : [];

  const selectedPendingPurchase = pendingPurchaseOrders.filter(o => selectedIds.some(item => item.id === o.id));
  const selectedAwaitingConfirm = awaitingConfirmOrders.filter(o => selectedIds.some(item => item.id === o.id));
  const selectedPurchased = purchasedOrders.filter(o => selectedIds.some(item => item.id === o.id));
  const selectedInWarehouse = inWarehouseOrders.filter(o => selectedIds.some(item => item.id === o.id));
  const selectedReadyToShip = readyToShipOrders.filter(o => selectedIds.some(item => item.id === o.id));
  const selectedShipped = shippedOrders.filter(o => selectedIds.some(item => item.id === o.id));
  const selectedDelivered = deliveredOrders.filter(o => selectedIds.some(item => item.id === o.id));

  // 可勾选的订单（排除 shipped、cancelled 和 payment_pending）
  const selectableOrders = orders.filter(o => o.order_status !== "shipped" && o.order_status !== "cancelled" && o.order_status !== "payment_pending");

  // 批量操作公共函数
  const handleBulkAction = (label, url, toastMsg, sourceList) => withBulkLabel(label, async () => {
      if (sourceList.length === 0) return;
      const payload = sourceList.map(o => ({
        id: o.id,
        data: { order_number: o.order_number }
      }));
      const res = await updateTenantOrder(url, payload);
      const innerCode = res?.data?.code;
      if (innerCode === 200) {
        toast.success(toastMsg);
      } else {
        const errors = res?.data?.errorInfo?.errors || [];
        if (errors.length > 0) {
          setBulkErrors(errors.map(e => e.errorMessage));
          setShowBulkErrors(true);
        } else {
        persistentToastError(res?.data?.message || "操作失败");
      }
    }

    fetchOrders();
  });

  const handleBulkQuickOrdered = () => handleBulkAction("正在标记已下单...", "order/info/handleMarkPurchased", "批量标记已下单成功", selectedPendingPurchase);
  const handleBulkInWarehouse  = () => handleBulkAction("正在入库...",       "order/info/handleMarkInWarehouse", "批量入库成功",       selectedPurchased);
  const handleBulkReadyToShip  = () => handleBulkAction("正在设置待发货...", "order/info/forceUpdate",          "批量待发货成功",     selectedInWarehouse);
  const handleBulkShip         = () => handleBulkAction("正在发货...",       "order/info/forceUpdate",          "批量发货成功",       selectedReadyToShip);
  const handleBulkArchive      = () => handleBulkAction("正在存档...",       "order/info/forceUpdate",          "批量存档成功",       selectedDelivered);

  const handleStatusClick = (order) => {
    // Quick link jump for simple pending_purchase orders
    if (order.order_status === "pending_purchase") {
      const urls = (order.product_url || "").split("\n").map(s => s.trim()).filter(Boolean);
      const isSimpleOrder = urls.length === 1 && !order.product_description && !order.user_note && (order.messages || []).length === 0;
      if (isSimpleOrder) {
        window.open(urls[0], "_blank");
        return;
      }
    }
    // Open order details for other cases
    setSelectedOrder(order);
    setShowAdminEdit(false);
  };

  const handleQuickOrdered = async (order) => {
    
    const payload = [order];

    handleBulkAction("正在标记已下单...", "order/info/handleMarkPurchased", "下单成功", payload);

    return;

    updateOrder(order.id, {
      order_id: order.id,
      order_status: "purchased",
      purchased_date: new Date().toISOString().split("T")[0],
      notice_key: 'order_purchased'
    });
    // await base44.functions.invoke('updateTenantOrder', {
    //   order_id: order.id,
    //   order_status: "purchased",
    //   purchased_date: new Date().toISOString().split("T")[0],
    //   notice_key: 'order_purchased'
    // });
    // fetchOrders();
  };

  const handleQuickInWarehouse = async (order) => {
    setSelectedOrder(order);
    setShowAdminEdit(false);
  };

  const handleDeleteCancelled = async (order) => {
    if (!window.confirm(`确认永久删除订单"${order.product_name}"？此操作不可撤销。`)) return;
    await base44.functions.invoke('mutateTenantEntity', { entity: 'Order', action: 'delete', id: order.id });
    fetchOrders();
  };

  const handleConfirmPaid = async (order) => {

    let payload = [{
      id: order.id,
      data: {
        order_number: order.order_number
      }
      
    }];

    // await base44.functions.invoke('order/info/confirmProof', payload);
    const res = await updateTenantOrder('order/info/confirmProof', payload);
    const innerCode = res?.data?.code;

    if (innerCode === 200) {
      toast.success(`订单 [${order.order_number}] 付费确认成功`);
    } else {
      const errors = res?.data?.errorInfo?.errors || [];
      if (errors.length > 0) {
        setBulkErrors(errors.map(e => e.errorMessage));
        setShowBulkErrors(true);
      } else {
        persistentToastError(res?.data?.message || "操作失败");
      }
    }

    fetchOrders();
  };

  const bulkMarkInWarehouse = () => handleBulkAction("正在入库...", "order/info/handleMarkPurchased", "批量入库成功", selectedPurchased);
  const bulkconfirmProof  = () => handleBulkAction("正在确认收款...", "order/info/confirmProof",       "批量确认收款成功", selectedAwaitingConfirm);

  // Find the shipping pool for a notified_shipment order
  const getOrderPool = (order) => {
    const orderId = String(order.id);
    return shippingPools.find(p => (p.order_ids || []).some(id => String(id) === orderId)) || null;
  };

  // 新窗口打开官方拼邮看板；被浏览器拦截时退回当前页打开
  const openOfficialPoolBoard = () => {
    const url = '/ShippingPool?view=official&tab=official_kanban';
    const win = window.open(url, '_blank');
    if (win) {
      try { win.opener = null; } catch { /* ignore */ }
      return;
    }
    toast.info('浏览器拦截了新窗口，已在当前页打开');
    window.location.assign(url);
  };

  const handleOpenPool = async (pool) => {
    const isOfficialPool = pool.is_admin_created === true;
    if (isOfficialPool) {
      openOfficialPoolBoard();
      return;
    }
    setSelectedPool(pool);
  };

  return (
    <Tabs value={activeTab} onValueChange={setActiveTab} className="space-y-4">
      <TabsList>
        <TabsTrigger value="physical" className="gap-1.5"><Package className="w-3.5 h-3.5" />实物订单</TabsTrigger>
        <TabsTrigger value="ticket" className="gap-1.5"><Ticket className="w-3.5 h-3.5" />票务订单</TabsTrigger>
      </TabsList>

      <TabsContent value="ticket">
        <AdminTicketOrders />
      </TabsContent>

      <TabsContent value="physical" className="space-y-4">
      <div className="flex items-center justify-between flex-wrap gap-2">
        <h1 className="text-xl font-bold text-gray-900">订单管理</h1>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => fetchOrders()}>
            <RefreshCw className="w-3.5 h-3.5 mr-1.5" />刷新
          </Button>
          <Button variant="outline" size="sm" onClick={() => { setShowArchived(v => !v); setSelectedIds([]); }}>
            {showArchived ? <><ArchiveRestore className="w-3.5 h-3.5 mr-1.5" />返回订单列表</> : <><Archive className="w-3.5 h-3.5 mr-1.5" />查看已存档</>}
          </Button>
          <ColumnCustomizer columns={columns} onChange={handleColumnsChange} />
        </div>
      </div>

      {/* Filters — full width, search flexes, others fixed */}
      <div className={`flex flex-wrap gap-2 items-center w-full transition-opacity ${bulkUpdating ? "pointer-events-none opacity-50" : ""}`}>
        {/* 搜索框 - 灵活适配 */}
        <div className="relative flex-1 min-w-[180px]">
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-gray-400" />
          <Input placeholder="搜索订单/商品/用户..." className="pl-8 h-8 text-sm w-full"
            value={search} onChange={e => setSearch(e.target.value)} />
        </div>

        {/* 订单状态 - 固定宽度 */}
        <Select value={statusFilter} onValueChange={(v) => { setStatusFilter(v); setSelectedIds([]); }}>
          <SelectTrigger className="w-36 h-8 text-xs shrink-0">
            <Filter className="w-3.5 h-3.5 mr-1 text-gray-400 shrink-0" />
            <SelectValue placeholder="所有状态" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">所有状态</SelectItem>
            {ALL_STATUSES.map(s => <SelectItem key={s.v} value={s.v}>{s.l}</SelectItem>)}
          </SelectContent>
        </Select>

        {/* 商城标签 - 固定宽度 */}
        <Select value={storeTagFilter} onValueChange={setStoreTagFilter}>
          <SelectTrigger className="h-8 text-xs w-28 shrink-0">
            <SelectValue placeholder="商城标签" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">商城标签</SelectItem>
            {[...new Set(storeTagRules.map(r => r.tag_label).filter(Boolean))].map(tag => (
              <SelectItem key={tag} value={tag}>{tag}</SelectItem>
            ))}
            <SelectItem value="其它">其它</SelectItem>
          </SelectContent>
        </Select>

        {/* 订单重量 - 固定宽度 */}
        <Select value={weightFilter} onValueChange={setWeightFilter}>
          <SelectTrigger className="h-8 text-xs w-28 shrink-0">
            <SelectValue placeholder="订单重量" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">订单重量</SelectItem>
            <SelectItem value="0-100">0–100g</SelectItem>
            <SelectItem value="100-500">100–500g</SelectItem>
            <SelectItem value="500-1000">500–1000g</SelectItem>
            <SelectItem value="1000+">1000g+</SelectItem>
          </SelectContent>
        </Select>

        {/* 物品尺寸 - 固定宽度 */}
        <Select value={itemSizeFilter} onValueChange={setItemSizeFilter}>
          <SelectTrigger className="h-8 text-xs w-28 shrink-0">
            <SelectValue placeholder="物品尺寸" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">物品尺寸</SelectItem>
            {[...new Set(itemSizeTemplates.map(t => t.title || t.name).filter(Boolean))].map(name => (
              <SelectItem key={name} value={name}>{name}</SelectItem>
            ))}
            <SelectItem value="未设置">未设置</SelectItem>
          </SelectContent>
        </Select>

        {/* 回复状态 - 固定宽度 */}
        <Select value={replyFilter} onValueChange={setReplyFilter}>
          <SelectTrigger className="h-8 text-xs w-28 shrink-0">
            <SelectValue placeholder="回复状态" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">回复状态</SelectItem>
            <SelectItem value="unread">有新消息</SelectItem>
            <SelectItem value="has_message">有留言</SelectItem>
            <SelectItem value="no_message">无留言</SelectItem>
          </SelectContent>
        </Select>

        {/* 日期段筛选 - 固定宽度 */}
        <div className="shrink-0">
          <DateRangeFilter value={dateRangeFilter} onChange={setDateRangeFilter} />
        </div>

        {/* 分组 - 固定宽度 */}
        <Select value={groupBy} onValueChange={v => { setGroupBy(v); setCollapsedGroups({}); }}>
          <SelectTrigger className="w-28 h-8 text-xs shrink-0">
            <LayoutList className="w-3.5 h-3.5 mr-1 text-gray-400 shrink-0" />
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="none">不分组</SelectItem>
            <SelectItem value="user_name">按用户名</SelectItem>
            <SelectItem value="order_status">按订单状态</SelectItem>
            <SelectItem value="online_store_tag">按商城标签</SelectItem>
          </SelectContent>
        </Select>

        {/* 清除筛选 - 固定宽度 */}
        {(search || statusFilter !== "all" || storeTagFilter !== "all" || weightFilter !== "all" || itemSizeFilter !== "all" || replyFilter !== "all" || dateRangeFilter) && (
          <button
            onClick={() => { setSearch(""); setStatusFilter("all"); setStoreTagFilter("all"); setWeightFilter("all"); setItemSizeFilter("all"); setReplyFilter("all"); setDateRangeFilter(null); setSelectedIds([]); }}
            className="flex items-center gap-1 text-xs text-gray-400 hover:text-gray-600 h-8 px-1 shrink-0"
          >
            <X className="w-3 h-3" />清除
          </button>
        )}
      </div>

      {/* Bulk actions — 分状态彩色条 */}
      {selectedPendingPurchase.length > 0 && (
        <div className="flex items-center gap-3 bg-purple-50 border border-purple-200 rounded-xl px-4 py-2.5">
          <ShoppingCart className="w-4 h-4 text-purple-500 shrink-0" />
          <span className="text-sm text-purple-700 font-medium">已选 {selectedPendingPurchase.length} 条待下单订单</span>
          <Button size="sm" className="h-7 text-xs bg-purple-600 hover:bg-purple-700 ml-auto"
            onClick={() => setPendingBulkAction({ title: "确认批量标记已下单", description: `确定将 ${selectedPendingPurchase.length} 条订单标记为已下单吗？`, onConfirm: handleBulkQuickOrdered })} disabled={bulkUpdating}>
            {bulkUpdating ? "处理中..." : "一键标记已下单"}
          </Button>
          <Button size="sm" variant="ghost" className="h-7 text-xs" disabled={bulkUpdating} onClick={() => setSelectedIds([])}>取消</Button>
        </div>
      )}
      {selectedAwaitingConfirm.length > 0 && (
        <div className="flex items-center gap-3 bg-red-50 border border-red-200 rounded-xl px-4 py-2.5">
          <CreditCard className="w-4 h-4 text-red-500 shrink-0" />
          <span className="text-sm text-red-700 font-medium">已选 {selectedAwaitingConfirm.length} 条待确认收款订单</span>
          <Button size="sm" className="h-7 text-xs bg-red-600 hover:bg-red-700 ml-auto"
            onClick={() => setPendingBulkAction({ title: "确认批量收款", description: `确定确认 ${selectedAwaitingConfirm.length} 条订单的收款吗？`, onConfirm: bulkconfirmProof })} disabled={bulkUpdating}>
            {bulkUpdating ? "处理中..." : "一键确认收款"}
          </Button>
          <Button size="sm" variant="ghost" className="h-7 text-xs" disabled={bulkUpdating} onClick={() => setSelectedIds([])}>取消</Button>
        </div>
      )}
      {selectedPurchased.length > 0 && (
        <div className="flex items-center gap-3 bg-orange-50 border border-orange-200 rounded-xl px-4 py-2.5">
          <PackageCheck className="w-4 h-4 text-orange-500 shrink-0" />
          <span className="text-sm text-orange-700 font-medium">已选 {selectedPurchased.length} 条已下单订单</span>
          <Button size="sm" className="h-7 text-xs bg-orange-600 hover:bg-orange-700 ml-auto"
            onClick={() => setPendingBulkAction({ title: "确认批量入库", description: `确定将 ${selectedPurchased.length} 条订单标记为已入库吗？`, onConfirm: handleBulkInWarehouse })} disabled={bulkUpdating}>
            {bulkUpdating ? "处理中..." : "一键入库"}
          </Button>
          <Button size="sm" variant="ghost" className="h-7 text-xs" disabled={bulkUpdating} onClick={() => setSelectedIds([])}>取消</Button>
        </div>
      )}
      {selectedInWarehouse.length > 0 && (
        <div className="flex items-center gap-3 bg-teal-50 border border-teal-200 rounded-xl px-4 py-2.5">
          <ClipboardCheck className="w-4 h-4 text-teal-500 shrink-0" />
          <span className="text-sm text-teal-700 font-medium">已选 {selectedInWarehouse.length} 条已入库订单</span>
          <Button size="sm" className="h-7 text-xs bg-teal-600 hover:bg-teal-700 ml-auto"
            onClick={() => setPendingBulkAction({ title: "确认批量待发货", description: `确定将 ${selectedInWarehouse.length} 条订单设置为待发货吗？`, onConfirm: handleBulkReadyToShip })} disabled={bulkUpdating}>
            {bulkUpdating ? "处理中..." : "一键待发货"}
          </Button>
          <Button size="sm" variant="ghost" className="h-7 text-xs" disabled={bulkUpdating} onClick={() => setSelectedIds([])}>取消</Button>
        </div>
      )}
      {selectedReadyToShip.length > 0 && (
        <div className="flex items-center gap-3 bg-blue-50 border border-blue-200 rounded-xl px-4 py-2.5">
          <Truck className="w-4 h-4 text-blue-500 shrink-0" />
          <span className="text-sm text-blue-700 font-medium">已选 {selectedReadyToShip.length} 条待发货订单</span>
          <Button size="sm" className="h-7 text-xs bg-blue-600 hover:bg-blue-700 ml-auto"
            onClick={() => setPendingBulkAction({ title: "确认批量发货", description: `确定将 ${selectedReadyToShip.length} 条订单标记为已发货吗？`, onConfirm: handleBulkShip })} disabled={bulkUpdating}>
            {bulkUpdating ? "处理中..." : "一键发货"}
          </Button>
          <Button size="sm" variant="ghost" className="h-7 text-xs" disabled={bulkUpdating} onClick={() => setSelectedIds([])}>取消</Button>
        </div>
      )}
      {selectedDelivered.length > 0 && canArchiveOrder && (
        <div className="flex items-center gap-3 bg-gray-50 border border-gray-200 rounded-xl px-4 py-2.5">
          <Archive className="w-4 h-4 text-gray-500 shrink-0" />
          <span className="text-sm text-gray-700 font-medium">已选 {selectedDelivered.length} 条已收货订单</span>
          <Button size="sm" className="h-7 text-xs bg-gray-600 hover:bg-gray-700 ml-auto"
            onClick={() => setPendingBulkAction({ title: "确认批量存档", description: `确定将 ${selectedDelivered.length} 条订单存档吗？`, onConfirm: handleBulkArchive })} disabled={bulkUpdating}>
            {bulkUpdating ? "处理中..." : "批量存档"}
          </Button>
          <Button size="sm" variant="ghost" className="h-7 text-xs" disabled={bulkUpdating} onClick={() => setSelectedIds([])}>取消</Button>
        </div>
      )}

      {/* 手动状态下拉兜底 — 仅当没有分状态条显示时 */}
      {selectedIds.length > 0 &&
        selectedPendingPurchase.length === 0 &&
        selectedAwaitingConfirm.length === 0 &&
        selectedPurchased.length === 0 &&
        selectedInWarehouse.length === 0 &&
        selectedReadyToShip.length === 0 &&
        selectedDelivered.length === 0 && (
        <div className="flex flex-wrap items-center gap-2 bg-gray-50 border border-gray-200 rounded-lg px-3 py-2 sticky top-14 z-30 shadow-md">
          <span className="text-sm text-gray-700 font-medium shrink-0">已选 {selectedIds.length} 条</span>
          <Select value={bulkStatus} onValueChange={setBulkStatus}>
            <SelectTrigger className="h-7 text-xs w-40">
              <SelectValue placeholder="批量设置状态" />
            </SelectTrigger>
            <SelectContent>
              {ALL_STATUSES.map(s => <SelectItem key={s.v} value={s.v}>{s.l}</SelectItem>)}
            </SelectContent>
          </Select>
          <Button size="sm" className="h-7 text-xs bg-blue-600 hover:bg-blue-700"
            onClick={handleBulkUpdate} disabled={!bulkStatus || bulkUpdating}>
            {bulkUpdating ? "更新中..." : "确认更新"}
          </Button>
          <Button size="sm" variant="ghost" className="h-7 text-xs" disabled={bulkUpdating} onClick={() => setSelectedIds([])}>取消</Button>
        </div>
      )}

      {/* Orders table */}
      <div className="relative border border-gray-200 rounded-xl overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="bg-gray-50 border-b border-gray-200">
              <th className="w-8 px-3 py-2 text-left">
                {groupBy === "none" && selectableOrders.length > 0 ? (
                  <Checkbox
                    checked={
                      selectableOrders.length > 0 &&
                      selectableOrders.every(o => selectedIds.some(item => item.id === o.id))
                    } onCheckedChange={toggleAll} />
                ) : null}
              </th>
              {visibleCols.map(col => (
                <th key={col.key}
                  className={`px-3 py-2 text-left text-xs font-medium text-gray-500 whitespace-nowrap ${col.sortable ? "cursor-pointer select-none hover:text-gray-800" : ""}`}
                  onClick={() => col.sortable && handleSort(col.key)}>
                  <div className="flex items-center gap-1">
                    {col.label}
                    {col.sortable && (
                      sortKey === col.key
                        ? (sortDir === "asc" ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />)
                        : <ChevronsUpDown className="w-3 h-3 opacity-30" />
                    )}
                  </div>
                </th>
              ))}
              <th className="px-3 py-2 text-left text-xs font-medium text-gray-500">操作</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            {loading ? (
              <tr><td colSpan={visibleCols.length + 2} className="text-center py-12 text-gray-400 text-sm">加载中...</td></tr>
            ) : filtered.length === 0 ? (
              <tr><td colSpan={visibleCols.length + 2} className="text-center py-12 text-gray-400 text-sm">暂无订单</td></tr>
            ) : (() => {
              const renderData = groupBy === "none" ? orders : filtered;

              // 入库前都合并成一条拆单组：付款、下单整组操作；purchased 之后才拆开各自入库
              const SPLIT_GROUP_STATUSES = [
                "pending_confirmation",
                "payment_pending",
                "awaiting_payment_confirmation",
                "paid",
                "pending_purchase",
              ];
              // 拆单分组 key：子单取 parent_order_id，父单（有标记且 split_index=0）取自身 id
              const splitParentKey = (o) => (o.parent_order_id != null && o.parent_order_id !== "")
                ? String(o.parent_order_id)
                : ((o.has_split_marker && Number(o.split_index) === 0) ? String(o.id) : null);

              /**
               * 列表分组：普通单 / 拆单组（付款前才合并）/ 拼邮池组
               */
              const buildGroupEntries = (list) => {
                const splitMap = new Map();
                list.forEach(o => {
                  const key = splitParentKey(o);
                  if (key == null) return;
                  if (!splitMap.has(key)) splitMap.set(key, []);
                  splitMap.get(key).push(o);
                });

                const used = new Set();
                const entries = [];
                for (const o of list) {
                  if (used.has(o.id)) continue;

                  const key = splitParentKey(o);
                  const members = key != null ? splitMap.get(key) : null;
                  if (members && members.length > 1
                      && members.every(m => SPLIT_GROUP_STATUSES.includes(m.order_status))) {
                    const sorted = [...members].sort((a, b) => Number(a.split_index ?? 0) - Number(b.split_index ?? 0));
                    sorted.forEach(m => used.add(m.id));
                    entries.push({ kind: "split", orders: sorted });
                    continue;
                  }

                  const poolId = o.consolidation_pool_id;
                  if (poolId != null) {
                    const poolMembers = list.filter(x => !used.has(x.id) && x.consolidation_pool_id === poolId);
                    if (poolMembers.length > 1) {
                      poolMembers.forEach(m => used.add(m.id));
                      entries.push({ kind: "pool", orders: poolMembers });
                      continue;
                    }
                  }

                  used.add(o.id);
                  entries.push({ kind: "single", orders: [o] });
                }
                return entries;
              };

              const renderOrderRow = (order, group = null) => {
                const pendingEdit = pendingEditRequests.find(r => r.order_id === parseInt(order.id));
                const isFirstOfGroup = !group || group.isFirst;
                const groupSpan = group?.span || 1;
                const selectable = (o) => o.order_status !== "shipped" && o.order_status !== "cancelled" && o.order_status !== "payment_pending";
                const groupSelectable = group ? group.orders.some(selectable) : false;
                const groupAllSelected = group ? group.orders.every(o => selectedIds.some(item => item.id === o.id)) : false;
                return (
                  <tr key={order.id} className={`hover:bg-gray-50 cursor-pointer ${pendingEdit ? "bg-orange-50/60" : ""}`} onClick={() => handleStatusClick(order)}>
                    {isFirstOfGroup && (
                    <td className="px-3 py-3 align-middle" rowSpan={groupSpan} onClick={e => e.stopPropagation()}>
                      {group ? (
                        groupSelectable && (
                          <Checkbox checked={groupAllSelected} onCheckedChange={() => toggleGroupSelect(group.orders)} />
                        )
                      ) : (
                        selectable(order) && (
                          <Checkbox checked={selectedIds.some(item => item.id === order.id)} onCheckedChange={() => toggleSelect(order.id, order.order_number)} />
                        )
                      )}
                    </td>
                    )}
                    {visibleCols.map(col => {
                      // 分组时状态列只在首行渲染，rowSpan 纵跨整组
                      if (col.key === "order_status" && group && !isFirstOfGroup) return null;
                      return (
                        <td key={col.key}
                          rowSpan={col.key === "order_status" && group ? groupSpan : undefined}
                          className="px-3 py-3 max-w-[220px] overflow-hidden">
                          {physicalController.renderCell(order, { ...col, _rules: storeTagRules }, {
                            userAvatars: userProfileMap,
                            storeTagRules,
                            matchStoreTagResult,
                            getStatusLabel,
                            onOpenFullpaySettlement: (order, data) => {
                              setSelectedFullpayOrder(order);
                              setSettlementData(data);
                              setShowFullpaySettlement(true);
                            }
                          })}
                        </td>
                      );
                    })}
                    {isFirstOfGroup && (
                    <td className="px-3 py-3 whitespace-nowrap align-middle" rowSpan={groupSpan} onClick={e => e.stopPropagation()}>
                      <div className="flex flex-wrap gap-1 items-center">
                        {(order.unread_roles || []).includes("admin") && (
                          <span className="inline-flex items-center gap-1 text-xs bg-red-100 text-red-600 border border-red-200 px-1.5 py-0.5 rounded-full font-medium animate-pulse">
                            <span className="w-1.5 h-1.5 rounded-full bg-red-500" />新消息
                          </span>
                        )}
                        {order.order_status === "in_warehouse" && (order.messages || []).some(m => m.split_request && m.split_request.status === "pending") && (
                          <span className="inline-flex items-center gap-1 text-xs bg-indigo-100 text-indigo-700 border border-indigo-200 px-1.5 py-0.5 rounded-full font-medium animate-pulse">
                            <Scissors className="w-3 h-3" />申请拆单
                          </span>
                        )}
                        {order.has_split_marker && !order.parent_order_id && order.split_index === -1 && (
                          <span className="inline-flex items-center gap-1 text-xs bg-indigo-100 text-indigo-700 border border-indigo-200 px-1.5 py-0.5 rounded-full font-medium">
                            <span className="text-[10px]">✂</span>待拆分
                          </span>
                        )}
                        {order.parent_order_id && (
                          <span className="inline-flex items-center gap-1 text-xs bg-purple-100 text-purple-700 border border-purple-200 px-1.5 py-0.5 rounded-full font-medium">
                            子 -{String(order.split_index || 0).padStart(2, '0')}
                          </span>
                        )}
                        {pendingEdit && (
                          <span className="inline-flex items-center gap-1 text-xs bg-orange-100 text-orange-700 border border-orange-300 px-1.5 py-0.5 rounded-full font-medium">
                            <AlertCircle className="w-3 h-3" />
                            {pendingEdit.edit_type === 'cancel_shipment' ? '申请重新入库' : '申请移至其他发货申请'}
                          </span>
                        )}
                        {order.order_status === "awaiting_payment_confirmation" && canPlaceOrder && (
                          <Button size="sm" variant="outline" className="h-6 text-xs px-2 text-green-600 border-green-200 hover:bg-green-50"
                            onClick={() => handleConfirmPaid(order)}>
                            确认已付款
                          </Button>
                        )}
                        {(order.order_status === "paid" || order.order_status === "pending_purchase") && canPlaceOrder && (
                          // 只有「还没拆」的订单才需要进详情页拆分；已拆分的父单/子单各自直接「已下单」
                          (order.has_split_marker && !order.parent_order_id && order.split_index === -1)
                            ? <Button size="sm" variant="outline" className="h-6 text-xs px-2 text-indigo-600 border-indigo-200"
                                onClick={() => { setShowAdminEdit(false); setSelectedOrder(order); }}>
                                查看详情
                              </Button>
                            : <Button size="sm" variant="outline" className="h-6 text-xs px-2 text-indigo-600 border-indigo-200"
                                onClick={() => handleQuickOrdered(order)}>
                                已下单
                              </Button>
                        )}
                        {/* 预出货：未付款时提交的显示「待付款」，付款成立后变蓝 */}
                        {order.pre_shipment && (
                          <PreShipmentBadge preShipment={order.pre_shipment} status={order.pre_shipment_status} />
                        )}
                        {order.order_status === "purchased" && canWarehouseIn && (
                          <Button size="sm" variant="outline" className="h-6 text-xs px-2 text-teal-600 border-teal-200"
                            onClick={() => handleQuickInWarehouse(order)}>
                            入库
                          </Button>
                        )}
                        {(() => {
                          const req = splitRequests.find(r => Number(r.order_id) === Number(order.id));
                          if (!req) return null;
                          return (
                            <>
                              <span className="inline-flex items-center gap-1 text-xs bg-indigo-100 text-indigo-700 border border-indigo-200 px-1.5 py-0.5 rounded-full font-medium">
                                拆单审核中
                              </span>
                              <Button size="sm" variant="outline" className="h-6 text-xs px-2 text-indigo-600 border-indigo-200 hover:bg-indigo-50"
                                onClick={() => setReviewSplitRequest(req)}>
                                <Scissors className="w-3 h-3 mr-1" />审核拆单
                              </Button>
                            </>
                          );
                        })()}
                        {order.order_status === "shipping_fee_pending" && (() => {
                          const pool = getOrderPool(order);
                          if (!pool) return null;
                          const isConsolidation = pool.consolidation_type && pool.consolidation_type !== "";
                          return (
                            <Button size="sm" variant="outline"
                              className={`h-6 text-xs px-2 ${isConsolidation ? "text-purple-600 border-purple-200 hover:bg-purple-50" : "text-orange-600 border-orange-200 hover:bg-orange-50"}`}
                              onClick={() => handleOpenPool(pool)}>
                              {isConsolidation ? <><Layers className="w-3 h-3 mr-1" />查看拼邮</> : <><Send className="w-3 h-3 mr-1" />查看发货申请</>}
                            </Button>
                          );
                        })()}
                        {(() => {
                          const pool = getOrderPool(order);
                          if (!pool) return null;
                          if (order.order_status === "shipping_fee_pending") return null; // already shown above
                          if (!["notified_shipment", "ready_to_ship", "notified_shipment_fee_paid", "notified_shipment_fee_pending", "shipped", "transited", "transit_shipped", "transit_forwarded", "transit_arrived", "delivered"].includes(order.order_status)) return null;
                          const isConsolidation = pool.consolidation_type && pool.consolidation_type !== "";
                          const isOfficialPool = pool.is_admin_created === true;
                          const poolHasPendingEdit = pendingEditRequests.some(r => String(r.target_pool_id) === String(pool.id));
                          return (
                            <>
                            {/* 官方拼邮用真实链接 target=_blank，避免 window.open 被浏览器拦截 */}
                            {isOfficialPool ? (
                              <Button asChild size="sm" variant="outline"
                                className="h-6 text-xs px-2 text-blue-600 border-blue-200 hover:bg-blue-50">
                                <a href="/ShippingPool?view=official&tab=official_kanban" target="_blank" rel="noopener noreferrer">
                                  <Layers className="w-3 h-3 mr-1" />查看官方拼邮
                                </a>
                              </Button>
                            ) : (
                              <Button size="sm" variant="outline"
                                className={`h-6 text-xs px-2 ${isConsolidation ? "text-purple-600 border-purple-200 hover:bg-purple-50" : "text-teal-600 border-teal-200 hover:bg-teal-50"}`}
                                onClick={() => handleOpenPool(pool)}>
                                {isConsolidation
                                  ? <><Layers className="w-3 h-3 mr-1" />查看拼邮</>
                                  : <><Send className="w-3 h-3 mr-1" />查看发货申请</>}
                              </Button>
                            )}
                            {isOfficialPool && (
                              <Button size="sm" variant="outline"
                                className="h-6 text-xs px-2 text-teal-600 border-teal-200 hover:bg-teal-50"
                                onClick={() => setSelectedPool(pool)}>
                                <Send className="w-3 h-3 mr-1" />查看发货申请
                              </Button>
                            )}
                            {poolHasPendingEdit && (
                              <span className="inline-flex items-center gap-1 text-xs bg-orange-100 text-orange-700 border border-orange-300 px-1.5 py-0.5 rounded-full font-medium">
                                <AlertCircle className="w-3 h-3" />
                                有待审批发货申请
                              </span>
                            )}
                            </>
                          );
                        })()}
                        {order.order_status === "cancelled" && (
                          <Button size="sm" variant="outline" className="h-6 text-xs px-2 text-red-600 border-red-200 hover:bg-red-50"
                            onClick={() => handleDeleteCancelled(order)}>
                            <Trash2 className="w-3 h-3 mr-1" />删除
                          </Button>
                        )}
                        {!showArchived && (order.order_status === "delivered" || order.order_status === "cancelled") && !order.is_archived && canArchiveOrder && (
                          <Button size="sm" variant="outline" className="h-6 text-xs px-2 text-gray-500 border-gray-200 hover:bg-gray-50"
                            onClick={() => handleArchiveOrder(order)}>
                            <Archive className="w-3 h-3 mr-1" />存档
                          </Button>
                        )}
                        {showArchived && (
                          <>
                            <Button size="sm" variant="outline" className="h-6 text-xs px-2 text-blue-500 border-blue-200 hover:bg-blue-50"
                              onClick={() => handleUnarchiveOrder(order)}>
                              <ArchiveRestore className="w-3 h-3 mr-1" />取消存档
                            </Button>
                            <Button size="sm" variant="outline" className="h-6 text-xs px-2 text-red-500 border-red-200 hover:bg-red-50"
                              onClick={() => handleDeleteOrder(order)}>
                              <Trash2 className="w-3 h-3 mr-1" />删除
                            </Button>
                          </>
                        )}
                      </div>
                    </td>
                    )}
                  </tr>
                );
              };

              if (groupBy === "none") {
                return buildGroupEntries(renderData).flatMap(entry => (
                  entry.orders.length > 1
                    ? entry.orders.map((o, idx) => renderOrderRow(o, {
                        span: entry.orders.length,
                        isFirst: idx === 0,
                        orders: entry.orders,
                        kind: entry.kind,
                      }))
                    : renderOrderRow(entry.orders[0])
                ));
              }

              // Build groups using controller
              const groups = {};
              filtered.forEach(order => {
                const key = physicalController.getGroupKey(order, groupBy, userProfileMap, storeTagRules, ALL_STATUSES, { matchStoreTagResult, getStatusLabel });
                if (!groups[key]) groups[key] = [];
                groups[key].push(order);
              });

              // Sort groups using controller
              const groupEntries = physicalController.sortGroups(Object.entries(groups), groupBy, ALL_STATUSES);

              return groupEntries.flatMap(([groupKey, groupOrders]) => {
                const isCollapsed = collapsedGroups[groupKey] !== false;
                // Find avatar for user_name grouping using controller
                const groupAvatarUrl = physicalController.getGroupAvatarUrl(groupKey, groupOrders, groupBy, userProfileMap);
                return [
                  <tr key={`group-${groupKey}`} className="bg-gray-100 border-y border-gray-200">
                    <td className="px-3 py-2 w-8" onClick={e => e.stopPropagation()}>
                      {!isCollapsed && (() => {
                        const selectable = groupOrders.filter(o => o.order_status !== "shipped" && o.order_status !== "cancelled" && o.order_status !== "payment_pending");
                        return selectable.length > 0 ? (
                          <Checkbox
                            checked={selectable.length > 0 && selectable.every(o => selectedIds.some(item => item.id === o.id))}
                            onCheckedChange={() => {
                              const ids = selectable.map(o => o.id);
                              const allSelected = ids.every(id => selectedIds.some(item => item.id === id));
                              if (allSelected) setSelectedIds(prev => prev.filter(item => !ids.includes(item.id)));
                              else setSelectedIds(prev => [...new Set([...prev, ...selectable.map(o => ({ id: o.id, order_number: o.order_number }))])]);
                            }}
                          />
                        ) : null;
                      })()}
                    </td>
                    <td colSpan={visibleCols.length + 1} className="px-3 py-2">
                      <button
                        className="flex items-center gap-2 text-xs font-semibold text-gray-700 hover:text-gray-900 w-full text-left"
                        onClick={() => setCollapsedGroups(prev => ({ ...prev, [groupKey]: !prev[groupKey] }))}
                      >
                        <ChevronDown className={`w-3.5 h-3.5 transition-transform ${isCollapsed ? "-rotate-90" : ""}`} />
                        {groupBy === "user_name" && (
                          groupAvatarUrl
                            ? <img src={groupAvatarUrl} alt="" className="w-5 h-5 rounded-full object-cover border border-gray-200 flex-shrink-0" />
                            : <div className="w-5 h-5 rounded-full bg-gray-300 flex items-center justify-center text-gray-600 text-[10px] font-medium flex-shrink-0">{groupKey[0]?.toUpperCase()}</div>
                        )}
                        <span>{groupKey}</span>
                        <span className="font-normal text-gray-400">({groupOrders.length} 条)</span>
                      </button>
                    </td>
                  </tr>,
                  ...(isCollapsed ? [] : groupOrders.map(renderOrderRow)),
                ];
              });
            })()}
          </tbody>
        </table>
        {bulkUpdating && (
          <div className="absolute inset-0 bg-white/80 backdrop-blur-sm flex flex-col items-center justify-center z-20 rounded-xl">
            <Loader2 className="w-6 h-6 text-blue-500 animate-spin mb-2" />
            <span className="text-sm text-gray-600 font-medium">{bulkActionLabel || "处理中..."}</span>
          </div>
        )}
      </div>

      <PaginationBar
        total={total}
        pageSize={pageSize}
        currentPage={currentPage}
        onPageChange={(p) => { setCurrentPage(p); setSelectedIds([]); }}
        onPageSizeChange={(s) => { setPageSize(s); resetPage(); setSelectedIds([]); }}
        className="mt-1"
      />

      {selectedOrder && (
        <OrderDetailPanel
          orderId={selectedOrder.id}
          currentUser={user}
          onClose={() => { setSelectedOrder(null); setShowAdminEdit(false); }}
          onRefresh={fetchOrders}
          onAdminEdit={() => setShowAdminEdit(true)}
        />
      )}

      {selectedOrder && showAdminEdit && canEditOrder && (
        <AdminOrderEditModal
          order={selectedOrder}
          initialItemSizeTemplates={itemSizeTemplates}
          shippingPools={shippingPools}
          currentUser={user}
          userProfileMap={userProfileMap}
          onClose={() => setShowAdminEdit(false)}
          onSaved={() => { setShowAdminEdit(false); setSelectedOrder(null); fetchOrders(); }}
          onOpenPool={async (poolId, isOfficialPool = false) => {
            setShowAdminEdit(false);
            setSelectedOrder(null);
            if (!poolId) return;
            
            if (isOfficialPool) {
              openOfficialPoolBoard();
              return;
            }
                        
            setSelectedPool({ id: poolId });
          }}
        />
      )}

      {reviewSplitRequest && (
        <SplitRequestReviewDialog
          request={reviewSplitRequest}
          order={orders.find(o => Number(o.id) === Number(reviewSplitRequest.order_id))}
          onClose={() => setReviewSplitRequest(null)}
          onSuccess={() => { setReviewSplitRequest(null); fetchOrders(); }}
        />
      )}

      {selectedPool && user && (
        <ShippingPoolDetailModal
          pool={selectedPool}
          isAdmin={true}
          currentUser={user}
          pendingEditRequests={pendingEditRequests.filter(r => r.pool_id === selectedPool.id)}
          boxTemplates={boxTemplates}
          allPools={shippingPools}
          shippingMethods={shippingMethods}
          transitLocations={transitLocations}
          transitShippingMethods={transitShippingMethods}
          defaultPackingFeeSingle={defaultPackingFeeSingle}
          defaultPackingFeeConsolidation={defaultPackingFeeConsolidation}
          onClose={() => { setSelectedPool(null); fetchOrders(); }}
          onUpdated={() => { setSelectedPool(null); fetchOrders(); }}
        />
      )}

      {/* One-time payment settlement modal */}
      {showFullpaySettlement && selectedFullpayOrder && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50">
          <div className="bg-white rounded-lg p-6 max-w-md w-full mx-4">
            <h3 className="text-lg font-semibold mb-4">一次付款结算</h3>
            <div className="space-y-3 text-sm">
              <div className="flex justify-between">
                <span className="text-gray-500">订单号：</span>
                <span className="font-mono">{selectedFullpayOrder.order_number}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-gray-500">用户：</span>
                <span>{selectedFullpayOrder.user_name}</span>
              </div>
              <div className="border-t pt-3 space-y-2">
                <div className="flex justify-between">
                  <span className="text-gray-500">预估重量：</span>
                  <span>{settlementData?.estimatedWeight}g</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-gray-500">预估运费：</span>
                  <span>¥{settlementData?.estimatedFee?.toLocaleString()}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-gray-500">实际重量：</span>
                  <Input
                    type="number"
                    value={actualWeight}
                    onChange={(e) => setActualWeight(e.target.value)}
                    className="w-24 h-7 text-right"
                    placeholder="输入实际重量"
                  />
                </div>
              </div>
              {settlementData && actualWeight && (
                <div className="bg-gray-50 p-3 rounded border">
                  <div className="flex justify-between mb-1">
                    <span className="text-gray-500">重量差异：</span>
                    <span className={settlementData.weightDiff > 0 ? 'text-orange-600 font-medium' : 'text-blue-600 font-medium'}>
                      {settlementData.weightDiff > 0 ? '+' : ''}{settlementData.weightDiff}g
                      ({actualWeight}g - {settlementData.estimatedWeight}g)
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-gray-500">运费差异：</span>
                    <span className={settlementData.feeDiff > 0 ? 'text-orange-600 font-medium' : 'text-blue-600 font-medium'}>
                      {settlementData.feeDiff > 0 ? '+' : '¥'}{Math.abs(settlementData.feeDiff).toLocaleString()} JPY
                    </span>
                  </div>
                  <div className="flex justify-between mt-2 pt-2 border-t">
                    <span className="font-semibold">结算状态：</span>
                    <span className={settlementData.feeDiff > 0 ? 'text-orange-600 font-bold' : settlementData.feeDiff < 0 ? 'text-blue-600 font-bold' : 'text-green-600 font-bold'}>
                      {settlementData.feeDiff > 0 ? '需补款' : settlementData.feeDiff < 0 ? '需退款' : '已结清'}
                    </span>
                  </div>
                </div>
              )}
            </div>
            <div className="flex gap-2 mt-6">
              <Button
                variant="outline"
                onClick={() => {
                  setShowFullpaySettlement(false);
                  setSelectedFullpayOrder(null);
                  setActualWeight("");
                }}
                className="flex-1"
              >
                取消
              </Button>
              <Button
                onClick={async () => {
                  if (!actualWeight) {
                    alert('请输入实际重量');
                    return;
                  }
                  setIsProcessing(true);
                  try {
                    const weight = parseFloat(actualWeight);
                    const res = await base44.functions.invoke('handleFullpayOnceSettlement', {
                      action: 'update_weight_and_calculate',
                      order_id: selectedFullpayOrder.id,
                      actual_weight_g: weight,
                      shipping_method_code: selectedFullpayOrder.fullpay_once_config?.shipping_method_code,
                      destination_country: selectedFullpayOrder.fullpay_once_config?.destination_country || selectedFullpayOrder.destination_country
                    });
                    
                    const calc = res.data?.calculation;
                    if (calc) {
                      const msg = calc.settlement_status === 'needs_supplement' 
                        ? `结算完成！需补款：¥${Math.abs(calc.fee_difference_jpy).toLocaleString()} JPY`
                        : calc.settlement_status === 'needs_refund'
                          ? `结算完成！需退款：¥${Math.abs(calc.fee_difference_jpy).toLocaleString()} JPY`
                          : '结算完成！运费已结清';
                      alert(msg);
                    }
                    
                    setShowFullpaySettlement(false);
                    setSelectedFullpayOrder(null);
                    setActualWeight("");
                    fetchOrders();
                  } catch (error) {
                    alert('结算失败：' + error.message);
                  } finally {
                    setIsProcessing(false);
                  }
                }}
                disabled={isProcessing || !actualWeight}
                className="flex-1 bg-blue-600 hover:bg-blue-700"
              >
                {isProcessing ? '处理中...' : '确认结算'}
              </Button>
            </div>
          </div>
        </div>
      )}
      </TabsContent>

      <ConfirmDialog
        open={!!pendingBulkAction}
        onOpenChange={(open) => { if (!open) setPendingBulkAction(null); }}
        title={pendingBulkAction?.title || ""}
        description={pendingBulkAction?.description || ""}
        confirmText="确认"
        cancelText="取消"
        onConfirm={() => {
          pendingBulkAction?.onConfirm?.();
          setPendingBulkAction(null);
        }}
      />

      <AlertDialog open={showBulkErrors} onOpenChange={setShowBulkErrors}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>部分操作失败</AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-1 max-h-60 overflow-y-auto">
                {bulkErrors.map((msg, i) => (
                  <div key={i} className="text-sm text-red-600">· {msg}</div>
                ))}
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogAction onClick={() => { setShowBulkErrors(false); setBulkErrors([]); }}>
              知道了
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Tabs>
  );
}