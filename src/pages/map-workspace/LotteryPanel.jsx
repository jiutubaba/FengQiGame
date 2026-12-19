import { useCallback, useEffect, useRef, useState } from "react";

import { Clipboard, Sparkles, Trash2 } from "lucide-react";
import { api } from "../../api/client";
import {
  Badge,
  Button,
  EmptyState,
  Field,
  InlineAlert,
  Modal,
  useConfirm,
  useToast,
} from "../../components/ui";
import { formatDate } from "../../utils/format";

export default function LotteryPanel({ mapId, onCount }) {
  const [lotteries, setLotteries] = useState([]),
    [lotteryOpen, setLotteryOpen] = useState(false),
    [lotteryToDelete, setLotteryToDelete] = useState(null),
    [permanentDeletingLottery, setPermanentDeletingLottery] = useState(false),
    [lottery, setLottery] = useState({
      title: "",
      description: "",
      drawAt: "",
      winnerCount: 1,
    });
  const [creatingLottery, setCreatingLottery] = useState(false);
  const [lotteryError, setLotteryError] = useState("");
  const lotteryCreateInFlight = useRef(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const toast = useToast();
  const confirmAction = useConfirm();
  const requestId = useRef(0);
  const load = useCallback(async () => {
    const current = ++requestId.current;
    setLoading(true);
    setError("");
    try {
      const data = await api("/api/maps/" + mapId + "/lotteries");
      if (requestId.current === current) {
        setLotteries(data);
        onCount(data.length);
      }
    } catch (err) {
      if (requestId.current === current) setError(err.message);
    } finally {
      if (requestId.current === current) setLoading(false);
    }
  }, [mapId, onCount]);
  useEffect(() => {
    load();
    return () => {
      requestId.current += 1;
    };
  }, [load]);
  const createLottery = async () => {
    if (lotteryCreateInFlight.current) return;
    lotteryCreateInFlight.current = true;
    setCreatingLottery(true);
    setLotteryError("");
    try {
      const created = await api(`/api/maps/${mapId}/lotteries`, {
        method: "POST",
        body: {
          ...lottery,
          drawAt: lottery.drawAt
            ? new Date(lottery.drawAt).toISOString()
            : null,
          rewardConfig: [],
        },
      });
      setLotteryOpen(false);
      setLottery({ title: "", description: "", drawAt: "", winnerCount: 1 });
      await load();
      try {
        await navigator.clipboard.writeText(
          `${location.origin}${created.publicPath}`,
        );
        toast("群抽已创建，公开链接已复制");
      } catch {
        toast("群抽已创建；链接复制失败，请在活动列表中重新复制。", "info");
      }
    } catch (error) {
      setLotteryError(error.message);
    } finally {
      lotteryCreateInFlight.current = false;
      setCreatingLottery(false);
    }
  };
  const draw = async (item) => {
    if (
      !(await confirmAction({
        title: "立即开奖",
        description: `确认立即为“${item.title}”开奖？`,
        detail: "系统会按当前报名名单和中奖人数生成开奖结果。",
        confirmLabel: "确认开奖",
        tone: "primary",
      }))
    )
      return;
    try {
      await api(`/api/maps/${mapId}/lotteries/${item.id}/draw`, {
        method: "POST",
      });
      toast("开奖完成");
      load();
    } catch (error) {
      toast(error.message, "danger");
    }
  };
  const cancelLottery = async (item) => {
    if (
      !(await confirmAction({
        title: "取消群抽",
        description: `确认取消群抽“${item.title}”？`,
        detail: "取消后活动不再接受报名，也不能继续开奖。",
        confirmLabel: "确认取消",
      }))
    )
      return;
    try {
      await api(`/api/maps/${mapId}/lotteries/${item.id}`, {
        method: "DELETE",
      });
      toast("群抽已取消");
      load();
    } catch (error) {
      toast(error.message, "danger");
    }
  };
  const permanentlyDeleteLottery = async () => {
    if (!lotteryToDelete) return;
    setPermanentDeletingLottery(true);
    try {
      await api(
        `/api/maps/${mapId}/lotteries/${lotteryToDelete.id}/permanent`,
        { method: "DELETE" },
      );
      setLotteryToDelete(null);
      await load();
      toast("群抽记录已永久删除");
    } catch (error) {
      toast(error.message, "danger");
    } finally {
      setPermanentDeletingLottery(false);
    }
  };
  return (
    <>
      {error && (
        <InlineAlert
          tone="danger"
          title="群抽活动读取失败"
          description={error}
          action={<Button onClick={load}>重新尝试</Button>}
        />
      )}
      {loading && !lotteries.length ? (
        <div className="loading-state">正在读取群抽活动…</div>
      ) : (
        (!error || lotteries.length > 0) && (
          <section
            id={`gift-panel-lotteries-${mapId}`}
            className="subsection-panel gift-lottery-panel gift-tab-panel"
            role="tabpanel"
            aria-labelledby={`gift-tab-lotteries-${mapId}`}
          >
            <div className="subsection-head">
              <div>
                <span className="eyebrow">GROUP LOTTERY</span>
                <h3>群抽活动</h3>
                <p>
                  公开链接无需后台账号，参与者信息与开奖结果保存在当前地图。
                </p>
              </div>
              <Button
                icon={Sparkles}
                disabled={creatingLottery}
                onClick={() => {
                  setLotteryError("");
                  setLotteryOpen(true);
                }}
              >
                创建群抽
              </Button>
            </div>
            {lotteries.length ? (
              <div className="table-shell">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>活动</th>
                      <th>状态</th>
                      <th>参与 / 名额</th>
                      <th>开奖时间</th>
                      <th className="align-right">操作</th>
                    </tr>
                  </thead>
                  <tbody>
                    {lotteries.map((item) => {
                      const expiredOpen =
                        item.status === "open" &&
                        item.drawAt &&
                        new Date(item.drawAt).getTime() <= Date.now();
                      const permanentlyDeletable =
                        item.status === "drawn" ||
                        item.status === "cancelled" ||
                        expiredOpen;
                      return (
                        <tr key={item.id}>
                          <td>
                            <strong>{item.title}</strong>
                          </td>
                          <td>
                            <Badge
                              tone={
                                item.status === "open" && !expiredOpen
                                  ? "positive"
                                  : "neutral"
                              }
                            >
                              {expiredOpen
                                ? "已过期"
                                : item.status === "open"
                                  ? "进行中"
                                  : item.status === "drawn"
                                    ? "已开奖"
                                    : "已取消"}
                            </Badge>
                          </td>
                          <td>
                            {item.participantCount} / {item.winnerCount}
                          </td>
                          <td>{formatDate(item.drawAt)}</td>
                          <td className="align-right">
                            <button
                              className="table-action"
                              onClick={async () => {
                                try {
                                  await navigator.clipboard.writeText(
                                    `${location.origin}${item.publicPath}`,
                                  );
                                  toast("公开链接已复制");
                                } catch {
                                  toast(
                                    "链接复制失败，请检查浏览器剪贴板权限后重试。",
                                    "danger",
                                  );
                                }
                              }}
                            >
                              <Clipboard size={14} />
                              复制链接
                            </button>
                            {item.status === "open" && (
                              <>
                                <button
                                  className="table-action"
                                  onClick={() => draw(item)}
                                >
                                  <Sparkles size={14} />
                                  开奖
                                </button>
                                {!expiredOpen && (
                                  <button
                                    className="table-action danger"
                                    onClick={() => cancelLottery(item)}
                                  >
                                    <Trash2 size={14} />
                                    取消
                                  </button>
                                )}
                              </>
                            )}
                            {permanentlyDeletable && (
                              <button
                                className="table-action danger"
                                onClick={() => setLotteryToDelete(item)}
                              >
                                <Trash2 size={14} />
                                删除记录
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : (
              <EmptyState
                icon={Sparkles}
                title="暂无群抽活动"
                description="创建后可将公开链接发送到玩家群。"
              />
            )}
          </section>
        )
      )}
      <Modal
        open={lotteryOpen}
        onClose={() => {
          if (!creatingLottery) setLotteryOpen(false);
        }}
        title="创建群抽活动"
        eyebrow="LOTTERY"
        footer={
          <>
            <Button
              onClick={() => setLotteryOpen(false)}
              disabled={creatingLottery}
            >
              取消
            </Button>
            <Button
              variant="primary"
              onClick={createLottery}
              disabled={creatingLottery || !lottery.title}
            >
              {creatingLottery ? "正在创建…" : "生成公开链接"}
            </Button>
          </>
        }
      >
        {lotteryError && (
          <InlineAlert
            tone="danger"
            title="群抽创建失败"
            description={lotteryError}
          />
        )}
        <Field label="活动标题">
          <input
            className="input"
            value={lottery.title}
            onChange={(event) =>
              setLottery({ ...lottery, title: event.target.value })
            }
          />
        </Field>
        <Field label="活动说明">
          <textarea
            className="input"
            rows="3"
            value={lottery.description}
            onChange={(event) =>
              setLottery({ ...lottery, description: event.target.value })
            }
          />
        </Field>
        <Field label="报名截止 / 计划开奖时间">
          <input
            className="input"
            type="datetime-local"
            value={lottery.drawAt}
            onChange={(event) =>
              setLottery({ ...lottery, drawAt: event.target.value })
            }
          />
        </Field>
        <Field label="中奖名额">
          <input
            className="input"
            type="number"
            min="1"
            max="100"
            value={lottery.winnerCount}
            onChange={(event) =>
              setLottery({
                ...lottery,
                winnerCount: Number(event.target.value),
              })
            }
          />
        </Field>
      </Modal>
      <Modal
        open={Boolean(lotteryToDelete)}
        onClose={() => {
          if (!permanentDeletingLottery) setLotteryToDelete(null);
        }}
        title="永久删除群抽记录"
        eyebrow="IRREVERSIBLE ACTION"
        danger
        footer={
          <>
            <Button
              onClick={() => setLotteryToDelete(null)}
              disabled={permanentDeletingLottery}
            >
              返回
            </Button>
            <Button
              variant="danger"
              onClick={permanentlyDeleteLottery}
              disabled={permanentDeletingLottery}
            >
              {permanentDeletingLottery ? "正在删除…" : "确认永久删除"}
            </Button>
          </>
        }
      >
        <div className="permanent-delete-target">
          <span>即将永久删除群抽记录</span>
          <strong>{lotteryToDelete?.title}</strong>
          <code>活动 ID：{lotteryToDelete?.id}</code>
        </div>
        <p className="warning-note danger-warning">
          活动记录、参与名单与开奖结果将一并删除，操作完成后无法恢复。
        </p>
      </Modal>
    </>
  );
}
