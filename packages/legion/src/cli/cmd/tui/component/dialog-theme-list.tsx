import { DialogSelect, type DialogSelectRef } from "../ui/dialog-select"
import { useTheme } from "../context/theme"
import { useDialog } from "../ui/dialog"
import { onCleanup } from "solid-js"

// kilocode_change start - categorize Legion themes and polish theme picker
const LEGION_THEMES = new Set(["legion", "legion-og", "legion-midnight", "legion-aurora", "legion-ember"])

export function DialogThemeList() {
  const theme = useTheme()
  const initial = theme.selected
  const options = Object.keys(theme.all())
    .sort((a, b) => {
      const aLegion = LEGION_THEMES.has(a) ? 0 : 1
      const bLegion = LEGION_THEMES.has(b) ? 0 : 1
      if (aLegion !== bLegion) return aLegion - bLegion
      return a.localeCompare(b, undefined, { sensitivity: "base" })
    })
    .map((value) => ({
      title: value,
      value,
      category: LEGION_THEMES.has(value) ? "Legion" : "Community",
      description: value === initial ? "Active" : undefined,
    }))
  const dialog = useDialog()
  let confirmed = false
  let ref: DialogSelectRef<string>

  onCleanup(() => {
    if (!confirmed) theme.set(initial)
  })

  return (
    <DialogSelect
      title="Themes"
      placeholder="Search themes (live preview)..."
      options={options}
      current={initial}
      footerHints={[
        { title: "↑/↓", label: "preview", side: "left" },
        { title: "Enter", label: "apply", side: "right" },
      ]}
      onMove={(opt) => {
        theme.set(opt.value)
      }}
      onSelect={(opt) => {
        theme.set(opt.value)
        confirmed = true
        dialog.clear()
      }}
      ref={(r) => {
        ref = r
      }}
      onFilter={(query) => {
        if (query.length === 0) {
          theme.set(initial)
          return
        }

        const first = ref.filtered[0]
        if (first) theme.set(first.value)
      }}
    />
  )
}
// kilocode_change end
