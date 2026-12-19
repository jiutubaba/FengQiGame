import { Modal, Button, Field, Switch, InlineAlert } from "../../components/ui";

export default function LeaderboardEditor({
  editing,
  setEditing,
  close,
  saving,
  save,
  saveError,
  removeLeaderboard,
}) {
  return (
    <Modal
      open={Boolean(editing)}
      onClose={close}
      closeOnEscape={!saving}
      closeOnBackdrop={!saving}
      title={`${editing?.id ? "编辑" : "新建"}排行榜`}
      eyebrow="LEADERBOARD DEFINITION"
      footer={
        <>
          {editing?.id && (
            <Button
              variant="danger"
              onClick={removeLeaderboard}
              disabled={saving}
            >
              删除排行榜
            </Button>
          )}
          <Button disabled={saving} onClick={close}>
            取消
          </Button>
          <Button
            variant="primary"
            onClick={save}
            disabled={
              saving ||
              !editing?.leaderboardKey ||
              !editing?.name ||
              !editing?.valueLabel
            }
          >
            {saving ? "正在保存…" : "保存"}
          </Button>
        </>
      }
    >
      {saveError && (
        <InlineAlert
          tone="danger"
          title="排行榜保存失败"
          description={saveError}
        />
      )}
      {editing && (
        <>
          <Field label="榜单名称">
            <input
              className="input"
              value={editing.name}
              onChange={(event) =>
                setEditing({ ...editing, name: event.target.value })
              }
              placeholder="例如 落地战力榜"
            />
          </Field>
          <Field
            label="榜单 Key"
            hint={
              editing.id
                ? "客户端接口的稳定标识，创建后不可修改"
                : "客户端上报和查询时使用，创建后不可修改"
            }
          >
            <input
              className="input"
              value={editing.leaderboardKey}
              disabled={Boolean(editing.id)}
              onChange={(event) =>
                setEditing({ ...editing, leaderboardKey: event.target.value })
              }
              placeholder="game_power"
            />
          </Field>
          <div className="field-grid-two">
            <Field label="数值名称">
              <input
                className="input"
                value={editing.valueLabel}
                onChange={(event) =>
                  setEditing({ ...editing, valueLabel: event.target.value })
                }
                placeholder="战力"
              />
            </Field>
            <Field label="排序方式">
              <select
                className="input"
                value={editing.sortDirection}
                onChange={(event) =>
                  setEditing({
                    ...editing,
                    sortDirection: event.target.value,
                  })
                }
              >
                <option value="desc">数值越高越靠前</option>
                <option value="asc">数值越低越靠前</option>
              </select>
            </Field>
          </div>
          <Field label="分数更新策略">
            <select
              className="input"
              value={editing.scoreUpdateMode}
              onChange={(event) =>
                setEditing({
                  ...editing,
                  scoreUpdateMode: event.target.value,
                })
              }
            >
              <option value="latest">每日首份样本覆盖当前成绩</option>
              <option value="best">每日首份样本仅在更优时更新</option>
              <option value="realtime_latest">实时更新样本</option>
              <option value="realtime_best">实时更新更优样本</option>
            </select>
          </Field>
          <Field label="接收上报">
            <Switch
              checked={editing.enabled}
              onChange={(value) => setEditing({ ...editing, enabled: value })}
              label={editing.enabled ? "已启用" : "已停用"}
            />
          </Field>
        </>
      )}
    </Modal>
  );
}
