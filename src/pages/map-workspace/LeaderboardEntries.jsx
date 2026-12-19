import { Ban, Trash2 } from "lucide-react";
import {
  formatDate,
  formatLeaderboardScore,
  formatNumber,
} from "../../utils/format";

export default function LeaderboardEntries({
  valueLabel,
  entries,
  snapshotId,
  manageable,
  selectedEntryIds,
  setSelectedEntryIds,
  loading,
  entriesDeleting,
  detailLoadError,
  blockingEntryId,
  removeEntry,
  blockEntryPlayer,
}) {
  return (
    <div
      className={
        "table-shell leaderboard-table-shell compact-rows" +
        (manageable && !snapshotId ? "" : " view-only")
      }
    >
      <table className="data-table">
        <thead>
          <tr>
            {manageable && !snapshotId && (
              <th className="check-cell">
                <label className="leaderboard-entry-check">
                  <input
                    type="checkbox"
                    aria-label="全选当前显示的排行榜记录"
                    checked={
                      entries.length > 0 &&
                      selectedEntryIds.length === entries.length
                    }
                    ref={(element) => {
                      if (element)
                        element.indeterminate =
                          selectedEntryIds.length > 0 &&
                          selectedEntryIds.length < entries.length;
                    }}
                    disabled={
                      loading || entriesDeleting || Boolean(detailLoadError)
                    }
                    onChange={(event) =>
                      setSelectedEntryIds(
                        event.target.checked
                          ? entries.map((entry) => entry.id)
                          : [],
                      )
                    }
                  />
                </label>
              </th>
            )}
            <th>名次</th>
            <th>玩家</th>
            <th>UID</th>
            <th>游戏等级</th>
            <th>{valueLabel}</th>
            <th>游戏次数</th>
            <th>更新时间</th>
            {manageable && !snapshotId && <th className="align-right">操作</th>}
          </tr>
        </thead>
        <tbody>
          {entries.map((entry) => (
            <tr key={`${snapshotId || "live"}-${entry.rank}-${entry.uid}`}>
              {manageable && !snapshotId && (
                <td className="check-cell">
                  <label className="leaderboard-entry-check">
                    <input
                      type="checkbox"
                      aria-label={`选择 ${entry.name}（${entry.uid}）`}
                      checked={selectedEntryIds.includes(entry.id)}
                      disabled={
                        loading || entriesDeleting || Boolean(detailLoadError)
                      }
                      onChange={(event) =>
                        setSelectedEntryIds((ids) =>
                          event.target.checked
                            ? [...ids, entry.id]
                            : ids.filter((id) => id !== entry.id),
                        )
                      }
                    />
                  </label>
                </td>
              )}
              <td className="rank-position">
                <span
                  className={`rank-number ${entry.rank <= 3 ? `rank-${entry.rank}` : ""}`}
                >
                  {entry.rank}
                </span>
              </td>
              <td className="rank-name">
                <strong>{entry.name}</strong>
              </td>
              <td className="rank-uid">
                <code>{entry.uid}</code>
              </td>
              <td className="rank-level">
                <span className="mobile-cell-label">等级 </span>
                {entry.gameLevel || "—"}
              </td>
              <td className="rank-score">
                <span className="mobile-cell-label">{valueLabel}</span>
                <strong title={String(entry.score)}>
                  {formatLeaderboardScore(entry.score)}
                </strong>
              </td>
              <td className="rank-games">
                <span className="mobile-cell-label">对局 </span>
                {formatNumber(entry.gameCount)}
              </td>
              <td className="muted-cell">{formatDate(entry.updatedAt)}</td>
              {manageable && !snapshotId && (
                <td className="align-right">
                  <span className="table-action-group">
                    <button
                      className="table-action danger"
                      disabled={
                        blockingEntryId === entry.id ||
                        entriesDeleting ||
                        loading
                      }
                      onClick={() => removeEntry(entry)}
                    >
                      <Trash2 size={14} />
                      移除
                    </button>
                    <button
                      className="table-action danger"
                      disabled={
                        blockingEntryId === entry.id ||
                        entriesDeleting ||
                        loading
                      }
                      onClick={() => blockEntryPlayer(entry)}
                    >
                      <Ban size={14} />
                      {blockingEntryId === entry.id ? "处理中…" : "拉黑"}
                    </button>
                  </span>
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
