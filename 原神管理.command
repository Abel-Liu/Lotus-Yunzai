#!/bin/zsh -f
cd -- "${0:A:h}" || exit 1
umask 077
export PATH="$HOME/.local/share/lotus-abel/node_modules/.bin:$HOME/.bun/bin:/opt/homebrew/bin:/usr/local/bin:$PATH"
entry=plugins/genshin/abel/main.ts
if ! command -v bun >/dev/null || [[ ! -f $entry || ! -d plugins/genshin/abel/node_modules/qrcode || ! -d plugins/genshin/abel/node_modules/fflate || ! -d plugins/genshin/abel/node_modules/vue ]]; then
  print '请确认已安装 Bun 1.4.4、检出原神子模块并运行 bun run genshin:init。'
  read -r '?按回车退出。'
  exit 1
fi

stop_local_web() {
  if [[ -n ${server_pid:-} ]]; then
    kill -TERM "$server_pid" 2>/dev/null
    wait "$server_pid" 2>/dev/null
    unset server_pid
  fi
}
trap stop_local_web EXIT
trap 'exit 0' INT TERM HUP

while true; do
  cat <<'MENU'

  Lotus-Yunzai · 原神本地工具

  1  打开 Web 管理页面
  2  米游社扫码登录
  3  查看登录状态
  4  更新角色数据
  5  导出最近一次成功的快照
  6  更新并导出 Excel 和 JSON

  0  退出工具
  输入 logout 可清除本机登录凭据，历史数据会保留。

MENU
  read -r 'choice?请选择操作 [1–6 / 0] > ' || break
  case "$choice" in
    0|q|Q) break ;;
    1)
      if /usr/sbin/lsof -nP -iTCP:2537 -sTCP:LISTEN -t >/dev/null 2>&1; then
        print '端口 2537 已被占用。请使用已打开的管理页面，或先在原终端停止服务。'
        continue
      fi
      bun --no-env-file "$entry" web &
      server_pid=$!
      sleep 1
      if kill -0 "$server_pid" 2>/dev/null; then
        read -r '?按回车停止本次 Web 服务并返回菜单。'
      fi
      stop_local_web
      ;;
    2) bun --no-env-file "$entry" login ;;
    3) bun --no-env-file "$entry" status ;;
    4|5|6)
      case "$choice" in
        4) action=update ;;
        5) action=export ;;
        6) action=sync ;;
      esac
      read -r 'role_id?请输入角色 UID（只有一个 UID 时直接回车）> ' || break
      if [[ -n $role_id && ! $role_id =~ ^[1-9][0-9]{8,9}$ ]]; then
        print 'UID 应为 9 或 10 位数字。'
        continue
      fi
      bun --no-env-file "$entry" "$action" "$role_id"
      ;;
    logout)
      read -r 'confirm?确认清除本机登录凭据？输入 y 确认 > ' || break
      [[ $confirm == [yY] ]] && bun --no-env-file "$entry" logout
      ;;
    *) print '请输入 1 至 6，或输入 0 退出。' ;;
  esac
done
exit 0
