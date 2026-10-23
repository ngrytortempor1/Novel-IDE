import { z } from "zod";

const color = z.string().regex(/^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i);
const colors = z
  .object({
    bg: color.optional(),
    surface: color.optional(),
    sidebar: color.optional(),
    raised: color.optional(),
    line: color.optional(),
    text: color.optional(),
    muted: color.optional(),
    accent: color.optional(),
    "accent-bg": color.optional(),
    hover: color.optional(),
    danger: color.optional(),
    green: color.optional(),
  })
  .strict();
const font = z
  .string()
  .max(256)
  .refine((s) => !/[{};<>\\\r\n]/.test(s));
export const uiProfileSchema = z
  .object({
    id: z
      .string()
      .min(1)
      .max(100)
      .regex(/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/),
    title: z.string().min(1).max(100),
    description: z.string().max(500).optional(),
    category: z
      .enum(["navigation", "writing", "appearance", "accessibility"])
      .optional(),
    ui: z
      .object({
        accent: z.enum(["violet", "blue", "green", "amber"]).optional(),
        density: z.enum(["comfortable", "compact"]).optional(),
        editorFont: z.enum(["serif", "sans", "mono"]).optional(),
        lineHeight: z.number().min(1.4).max(2.6).optional(),
        assistantPosition: z.enum(["left", "right"]).optional(),
        toolbar: z.boolean().optional(),
        toolbarItems: z
          .array(
            z.enum([
              "snippet",
              "bold",
              "italic",
              "dialogue",
              "link",
              "selectionSnippet",
              "ruby",
              "annotation",
              "consult",
            ]),
          )
          .max(9)
          .optional(),
        proseWidth: z.enum(["legacy", "32", "40", "48", "fluid"]).optional(),
        textFocus: z.enum(["none", "paragraph", "sentence"]).optional(),
        typewriter: z.boolean().optional(),
        progressVisible: z.boolean().optional(),
        navigationLabels: z.boolean().optional(),
        commandHints: z.boolean().optional(),
        reduceMotion: z.boolean().optional(),
        custom: z
          .object({
            colors: z
              .object({ dark: colors.optional(), light: colors.optional() })
              .strict()
              .optional(),
            fontFamily: font.optional(),
            fontSize: z.number().int().min(10).max(20).optional(),
            editorFontFamily: font.optional(),
            radius: z.number().int().min(0).max(24).optional(),
            sidebarPosition: z.enum(["left", "right"]).optional(),
            navigation: z
              .array(
                z
                  .object({
                    id: z.enum([
                      "explorer",
                      "search",
                      "snippets",
                      "export",
                      "plugins",
                      "research",
                    ]),
                    label: z.string().min(1).max(40).optional(),
                    visible: z.boolean().optional(),
                  })
                  .strict(),
              )
              .max(6)
              .optional(),
          })
          .strict()
          .optional(),
      })
      .strict(),
  })
  .strict();
export type UIProfileContribution = z.infer<typeof uiProfileSchema>;
