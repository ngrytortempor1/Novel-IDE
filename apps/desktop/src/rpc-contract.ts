import { librarySchemas } from "./library-contract";
import { z } from "zod";
import { uiProfileSchema } from "../../../packages/plugin-sdk/src/ui";
import {
  speechCoursePreviewSchema,
  speechCourseSaveSchema,
} from "./speech-course-contract";

// Desk snapshots store the author's normalized UI, including their own CSS.
// External profile contributions still use the smaller schema without CSS.
const contributedCustomUI = uiProfileSchema.shape.ui.shape.custom.unwrap();
const customUISettingsSchema = contributedCustomUI.required().extend({
  enabled: z.boolean(),
  css: z.string().max(32768),
  colors: contributedCustomUI.shape.colors.unwrap().required(),
  navigation: z
    .array(
      contributedCustomUI.shape.navigation.unwrap().element.required().extend({
        label: z.string().min(1).max(40).refine((value) => !!value.trim()),
      }),
    )
    .max(6)
    .refine((items) => new Set(items.map((item) => item.id)).size === items.length),
});

export const revisionSchema = z.string().regex(/^[a-f0-9]{64}$/);
export const uuid = z.string().uuid();
const doc = z.object({ project_id: uuid, node_id: uuid });
const revisionReportSchema = doc.extend({
  milestone_id: uuid,
  milestone_revision: revisionSchema,
  body_revision: revisionSchema,
  reason: z.string().min(1).max(16384),
  setting_ids: z.array(uuid).max(32),
  annotation_ids: z.array(uuid).max(32),
});
const disagreementSchema = doc.extend({
  body_revision: revisionSchema,
  reason: z.string().min(1).max(2048),
  findings: z
    .array(
      z
        .object({
          task_id: uuid,
          artifact_id: uuid,
          run_id: uuid,
          finding_id: uuid,
          decision: z.enum(["adopt", "reject", "hold"]),
        })
        .strict(),
    )
    .length(2),
});
const projectRequest = z.object({ project_id: uuid }).strict();
const emptyRequest = z.object({}).strict();

export const schemas: Record<string, z.ZodTypeAny> = {
  ...librarySchemas,
  "origins.list": projectRequest,
  "scene.transform.list": projectRequest,
  "origins.record": doc
    .extend({
      revision: revisionSchema,
      start: z.number().int().nonnegative(),
      end: z.number().int().positive(),
      text: z.string().min(1).max(65536),
      note: z.string().min(1).max(2000),
    })
    .strict(),
  "scene.transform.preview": doc
    .extend({
      kind: z.enum(["split", "merge"]),
      title: z.string().max(500),
      point: z.number().int().nonnegative().optional(),
    })
    .strict(),
  "scene.transform.apply": projectRequest
    .extend({
      action: z.literal("apply"),
      plan: doc
        .extend({
          kind: z.enum(["split", "merge"]),
          title: z.string().max(500),
          point: z.number().int().nonnegative().optional(),
          new_id: uuid,
        })
        .strict(),
      token: revisionSchema,
      operation_id: uuid,
    })
    .strict(),
  "scene.transform.undo": projectRequest
    .extend({ action: z.literal("undo"), operation_id: uuid })
    .strict(),
  "impact.list": projectRequest,
  "impact.begin": doc
    .extend({
      revision: z.string().max(64),
      source_revision: revisionSchema,
      id: uuid,
    })
    .strict(),
  "impact.remove": z
    .object({ project_id: uuid, revision: z.string().max(64), id: uuid })
    .strict(),
  "impact.scan": z.object({ project_id: uuid, id: uuid }).strict(),
  "impact.context": doc.extend({ id: uuid, token: revisionSchema }).strict(),
  "impact.confirm": doc
    .extend({
      id: uuid,
      revision: z.string().max(64),
      token: revisionSchema,
      note: z.string().min(1).max(4000),
    })
    .strict(),
  "knowledge.get": projectRequest,
  "knowledge.inspect": projectRequest,
  "knowledge.baseline": z
    .object({
      project_id: uuid,
      revision: z.string().max(64),
      token: revisionSchema,
    })
    .strict(),
  "knowledge.remove": z
    .object({ project_id: uuid, revision: z.string().max(64), id: uuid })
    .strict(),
  "knowledge.view": doc
    .extend({ audience: z.union([z.literal("reader"), uuid]) })
    .strict(),
  "knowledge.save": z
    .object({
      project_id: uuid,
      revision: z.string().max(64),
      fact: z
        .object({
          id: uuid,
          text: z.string().min(1).max(4000),
          reveal: doc
            .omit({ project_id: true })
            .extend({ revision: revisionSchema })
            .strict()
            .nullable(),
          learns: z
            .array(
              z
                .object({
                  character_id: uuid,
                  node_id: uuid,
                  revision: revisionSchema,
                })
                .strict(),
            )
            .max(64),
          uses: z
            .array(
              z
                .object({
                  id: uuid,
                  audience: z.union([z.literal("reader"), uuid]),
                  node_id: uuid,
                  revision: revisionSchema,
                  start: z.number().int().nonnegative(),
                  end: z.number().int().positive(),
                  quote: z.string().min(1).max(16000),
                })
                .strict(),
            )
            .max(256),
        })
        .strict(),
    })
    .strict(),
  "memory.resume.list": emptyRequest,
  "memory.resume.inspect": z.object({ id: uuid }).strict(),
  "memory.resume.acknowledge": z
    .object({
      id: uuid,
      revision: z.string().regex(/^[a-f0-9]{64}$/),
      checks: z
        .object({
          drafts: z.literal(true),
          revisions: z.literal(true),
          questions: z.literal(true),
          proposals: z.literal(true),
        })
        .strict(),
    })
    .strict(),
  ping: z.object({}),
  "workspace.list": z.object({}),
  "project.create": z.object({ name: z.string().min(1).max(500) }),
  "project.structure": z.object({ project_id: uuid }),
  "bridge.state.get": z
    .object({
      project_id: uuid,
      namespace: z
        .string()
        .min(1)
        .max(120)
        .regex(/^[A-Za-z0-9._-]+$/),
    })
    .strict(),
  "bridge.state.list": projectRequest,
  "bridge.state.set": z
    .object({
      project_id: uuid,
      namespace: z
        .string()
        .min(1)
        .max(120)
        .regex(/^[A-Za-z0-9._-]+$/),
      revision: z.union([z.literal(""), revisionSchema]),
      data: z.record(z.unknown()),
      operation_id: uuid,
      source_revisions: z
        .record(uuid, revisionSchema)
        .refine((sources) => Object.keys(sources).length <= 500),
    })
    .strict(),
  "bridge.sources.check": z
    .object({
      project_id: uuid,
      source_revisions: z
        .record(uuid, revisionSchema)
        .refine((sources) => Object.keys(sources).length <= 500),
    })
    .strict(),
  "bridge.documents.page": z
    .object({
      project_id: uuid,
      node_ids: z.array(uuid).max(500),
      offset: z.number().int().min(0).max(500),
      limit: z.number().int().min(1).max(50),
      structure_revision: revisionSchema.optional(),
    })
    .strict(),
  "research.get": z.object({ project_id: uuid }),
  "research.resume.list": z
    .object({ project_id: uuid, task_id: uuid.optional() })
    .strict(),
  "research.resume.get": z.object({ project_id: uuid, id: uuid }).strict(),
  "research.resume.finish": z
    .object({
      project_id: uuid,
      id: uuid,
      revision: z.string().max(64),
      completed: z.boolean(),
    })
    .strict(),
  "research.set": z.object({
    project_id: uuid,
    revision: z.string(),
    data: z.record(z.unknown()),
  }),
  "git.status": z.object({ project_id: uuid }),
  "git.init": z.object({ project_id: uuid }),
  "git.commit": z.object({
    project_id: uuid,
    message: z.string().min(1).max(2000),
  }),
  "project.recover": z.object({ project_id: uuid }),
  "node.create": z.object({
    project_id: uuid,
    kind: z.enum([
      "part",
      "chapter",
      "scene",
      "character",
      "world",
      "note",
      "reference",
      "term",
      "timeline",
    ]),
    title: z.string().min(1).max(500),
    parent: z.string().optional(),
    content: z.string().max(20_000_000).optional(),
  }),
  "node.update": doc.extend({
    title: z.string().min(1).max(500).optional(),
    parent: z.string().optional(),
    status: z.string().optional(),
    memo: z.string().optional(),
    order: z.number().finite().optional(),
  }),
  "node.delete": doc
    .extend({
      operation_id: uuid.optional(),
      plan_revision: revisionSchema.optional(),
      replacements: z.record(uuid, uuid).optional(),
    })
    .strict(),
  "node.delete.preview": doc
    .extend({
      replacements: z.record(uuid, uuid).optional(),
      scan_revision: revisionSchema.optional(),
      offset: z.number().int().min(0).max(10000).optional(),
    })
    .strict(),
  "node.delete.document_preview": doc
    .extend({
      replacements: z.record(uuid, uuid),
      scan_revision: revisionSchema,
      preview_node_id: uuid,
      offset: z.number().int().min(0).max(20000000).optional(),
      limit: z.number().int().min(1).max(4096).optional(),
    })
    .strict(),
  "node.reorder": z.object({
    project_id: uuid,
    parent: z.string(),
    revision: z.string().regex(/^[a-f0-9]{64}$/),
    node_ids: z.array(uuid).max(10000),
  }),
  "document.read": doc,
  "document.excerpt": doc.strict(),
  "revision.ui.get": projectRequest,
  "revision.ui.set": z
    .object({
      project_id: uuid,
      revision: z.union([z.literal(""), revisionSchema]),
      data: z
        .object({
          schema_version: z.literal(1),
          items: z
            .array(
              z
                .object({
                  key: z.string().min(1).max(200),
                  basis: z.string().max(200),
                  state: z.enum(["pending", "held", "resolved"]),
                })
                .strict(),
            )
            .max(1000),
        })
        .strict(),
      source_revisions: z
        .record(uuid, revisionSchema)
        .refine((sources) => Object.keys(sources).length <= 500),
    })
    .strict(),
  "document.check": doc,
  "document.propose": doc.extend({
    revision: z.string(),
    after: z.string().max(20000000),
  }),
  "document.write": doc.extend({
    revision: z.string().regex(/^[a-f0-9]{64}$/),
    content: z.string().max(20_000_000),
    operation_id: uuid.optional(),
  }),
  "recovery.list": z.object({}),
  "recovery.read": doc,
  "recovery.write": doc.extend({
    base_revision: z.string().regex(/^[a-f0-9]{64}$/),
    revision: z.string().regex(/^(|[a-f0-9]{64})$/),
    content: z.string().max(20_000_000),
  }),
  "recovery.remove": doc.extend({
    revision: z.string().regex(/^[a-f0-9]{64}$/),
  }),
  search: z.object({
    project_id: uuid.optional(),
    query: z.string().max(1000),
    case_sensitive: z.boolean().optional(),
  }),
  "settings.get": z.object({}),
  "settings.recover": z.object({}),
  "settings.set": z.record(z.unknown()),
  "snippets.get": z.object({ project_id: uuid }),
  "snippets.read": z.object({ project_id: uuid }),
  "snippets.write": z.object({
    project_id: uuid,
    revision: z.string().max(128),
    data: z.record(z.unknown()),
  }),
  "snippets.set": z.object({
    project_id: uuid,
    revision: z.string().max(128).optional(),
    data: z.record(z.unknown()),
  }),
  "presets.get": z.object({ project_id: uuid }),
  "presets.set": z.object({ project_id: uuid, data: z.record(z.unknown()) }),
  "history.list": z.object({ project_id: uuid, node_id: z.string() }),
  "history.read": z.object({
    project_id: uuid,
    node_id: z.string(),
    snapshot: z.string().max(200),
  }),
  "history.restore": z.object({
    project_id: uuid,
    node_id: z.string(),
    snapshot: z.string().max(200),
    revision: z.string().optional(),
  }),
  "export.submit": z.object({
    project_id: uuid,
    format: z.enum(["docx", "pdf", "md", "html", "epub"]),
    node_ids: z.array(uuid).optional(),
    selection_order: z.boolean().optional(),
    preset: z.record(z.unknown()),
    title: z.string().optional(),
    range: z
      .object({
        node_id: uuid,
        revision: z.string(),
        start: z.number().int().nonnegative(),
        end: z.number().int().positive(),
      })
      .optional(),
  }),
  "export.preview": projectRequest
    .extend({
      node_ids: z.array(uuid).max(10000),
      selection_order: z.boolean(),
      range: doc
        .omit({ project_id: true })
        .extend({
          revision: revisionSchema,
          start: z.number().int().nonnegative(),
          end: z.number().int().positive(),
        })
        .strict()
        .nullable()
        .optional(),
    })
    .strict(),
  "export.list": z.object({ project_id: uuid }),
  "diagnostics.list": z.object({}),
  "export.status": z.object({ job_id: uuid }),
  "export.cancel": z.object({ job_id: uuid }),
  "backup.create": z.object({}),
  "ai.apply": z.object({
    proposal_id: uuid,
    approved: z.literal(true),
    proposal_digest: z.string().regex(/^[a-f0-9]{64}$/),
    base_revision: z.string().regex(/^[a-f0-9]{64}$/),
  }),
  "ai.reject": z.object({ proposal_id: uuid }),
  "ai.proposals": z.object({ session_id: uuid.optional() }),
  "ai.revoke": z.object({}),
  "session.list": z.object({
    project_id: uuid,
    cursor: z.number().int().min(0).max(1024).optional(),
  }),
  "session.read": z.object({ project_id: uuid, session_id: uuid }),
  "session.save": z.object({
    project_id: uuid,
    session_id: uuid,
    data: z.unknown(),
  }),
  "annotations.list": z.object({ project_id: uuid }),
  "aliases.get": z.object({ project_id: uuid }),
  "speech.dictionary.get": z.object({ project_id: uuid }),
  "speech.course.preview": speechCoursePreviewSchema,
  "speech.course.save": speechCourseSaveSchema,
  "speech.course.list": z
    .object({
      project_id: uuid,
      offset: z.number().int().min(0).max(1000).optional(),
    })
    .strict(),
  "speech.course.read": z
    .object({
      project_id: uuid,
      course_id: uuid,
      revision: revisionSchema.optional(),
    })
    .strict(),
  "speech.course.inspect": z
    .object({
      project_id: uuid,
      course_id: uuid,
      revision: revisionSchema,
      index: z.number().int().min(0).max(127),
      offset: z.number().int().min(0).max(20000000).optional(),
    })
    .strict(),
  "speech.confirmation.list": z
    .object({
      project_id: uuid,
      offset: z.number().int().min(0).max(10000).optional(),
    })
    .strict(),
  "series.create": z.object({ name: z.string().min(1).max(256) }).strict(),
  "series.list": emptyRequest,
  "series.read": z
    .object({
      series_id: uuid,
      cursor: z.number().int().min(0).max(1024).optional(),
    })
    .strict(),
  "series.entity.get": z
    .object({
      series_id: uuid,
      entity_id: uuid,
      entity_revision: revisionSchema.optional(),
    })
    .strict(),
  "series.entity.update": z
    .object({
      series_id: uuid,
      entity_id: uuid,
      series_revision: revisionSchema,
      revision: z.string().max(64),
      name: z.string().min(1).max(256),
      kind: z.enum(["character", "world", "place", "term"]),
      fields: z.record(z.string().max(8192)),
    })
    .strict(),
  "series.bindings": z.object({ project_id: uuid }),
  "series.attach": z
    .object({
      project_id: uuid,
      series_id: uuid,
      entity_id: uuid,
      entity_revision: revisionSchema,
      revision: z.string().max(64),
      overrides: z.record(z.unknown()),
    })
    .strict(),
  "series.view": z
    .object({ project_id: uuid, series_id: uuid, entity_id: uuid })
    .strict(),
  "series.compare": z
    .object({
      project_id: uuid,
      series_id: uuid,
      entity_id: uuid,
      new_revision: revisionSchema,
    })
    .strict(),
  "series.adopt": z
    .object({
      project_id: uuid,
      series_id: uuid,
      entity_id: uuid,
      new_revision: revisionSchema,
      revision: z.string().max(64),
      resolutions: z.record(z.enum(["keep_override", "use_new_base"])),
    })
    .strict(),
  "series.dependencies": z
    .object({ series_id: uuid, entity_id: uuid })
    .strict(),
  "speech.dictionary.set": z
    .object({
      project_id: uuid,
      revision: z.string().max(64),
      items: z
        .array(
          z
            .object({
              text: z.string().min(1).max(128),
              reading: z.string().min(1).max(256),
            })
            .strict(),
        )
        .max(256),
    })
    .strict(),
  "aliases.update": doc
    .extend({
      revision: z.string().max(64),
      names: z.array(z.string().min(1).max(256)).max(32),
    })
    .strict(),
  "links.backlinks": z
    .object({
      project_id: uuid,
      target_id: uuid,
      node_ids: z.array(uuid).max(10000).optional(),
      cursor: z.number().int().min(0).max(100000).optional(),
      limit: z.number().int().min(1).max(100).optional(),
    })
    .strict(),
  "mentions.query": z
    .object({
      project_id: uuid,
      node_ids: z.array(uuid).max(10000).optional(),
      cursor: z.number().int().min(0).max(10000).optional(),
      limit: z.number().int().min(1).max(100).optional(),
    })
    .strict(),
  "timeline.layout": z.object({ project_id: uuid }),
  "timeline.update": z
    .object({
      project_id: uuid,
      revision: z.string().max(64),
      event_id: z.string().min(1).max(128),
      change: z.record(z.string().max(8192)),
    })
    .strict(),
  "manuscript.index": z
    .object({ project_id: uuid, node_ids: z.array(uuid).max(10000).optional() })
    .strict(),
  "document.read_range": doc
    .extend({
      revision: revisionSchema,
      start: z.number().int().nonnegative(),
      end: z.number().int().nonnegative(),
    })
    .strict(),
  "annotations.upsert": z
    .object({
      project_id: uuid,
      revision: z.string().max(64),
      annotation: z.record(z.unknown()),
    })
    .strict(),
  "annotations.resolve": z
    .object({
      project_id: uuid,
      revision: z.string().max(64),
      annotation_id: uuid,
      resolved: z.boolean(),
    })
    .strict(),
  "annotations.locate": z
    .object({ project_id: uuid, annotation_id: uuid })
    .strict(),
  "annotations.reanchor": z
    .object({
      project_id: uuid,
      revision: z.string().max(64),
      annotation_id: uuid,
      body_revision: revisionSchema,
      start: z.number().int().nonnegative(),
      end: z.number().int().nonnegative(),
      exact: z.string().max(65536),
    })
    .strict(),
  "annotations.defer": z
    .object({
      project_id: uuid,
      revision: z.string().max(64),
      annotation_id: uuid,
    })
    .strict(),
  "annotations.track": doc
    .extend({
      revision: z.string().max(64),
      body_revision: revisionSchema,
      anchors: z
        .array(
          z
            .object({
              id: uuid,
              start: z.number().int().nonnegative(),
              end: z.number().int().nonnegative(),
              exact: z.string().max(65536),
              changed: z.boolean(),
              deleted: z.boolean(),
            })
            .strict(),
        )
        .max(10000),
    })
    .strict(),
  "writing.memory.list": z.object({ project_id: uuid }),
  "desk.candidates": z
    .object({
      project_id: uuid,
      offset: z.number().int().min(0).max(100000).optional(),
      limit: z.number().int().min(1).max(50).optional(),
      revision: revisionSchema.optional(),
      query: z.string().max(1000).optional(),
    })
    .strict(),
  "desk.saved": projectRequest,
  "desk.save": z
    .object({
      project_id: uuid,
      revision: z.string().max(64),
      operation_id: uuid,
      data_revision: revisionSchema,
      profile: z
        .object({
          node_id: uuid,
          reference_ids: z.array(uuid).max(7),
          task_id: uuid.nullable(),
          focus: z.boolean(),
          show_task: z.boolean(),
          theme: z.enum(["dark", "light"]),
          font_size: z.number().int().min(10).max(40),
          wrap: z.boolean(),
          line_numbers: z.boolean(),
          workbench: z
            .object({
              workflow: z.enum(["manual", "draft", "reference", "revision"]),
              layout: z
                .object({
                  panel: z.enum([
                    "explorer",
                    "search",
                    "snippets",
                    "export",
                    "plugins",
                    "settings",
                    "research",
                  ]),
                  referenceVisible: z.boolean(),
                  sidebar: z.boolean(),
                  bottom: z.boolean(),
                  aiVisible: z.boolean(),
                  split: z.boolean(),
                  preview: z.boolean(),
                  writingOpen: z.boolean(),
                  reviewOpen: z.boolean().optional(),
                  planningDocked: z.boolean().optional(),
                  focusMode: z.boolean(),
                  deskFocus: z.boolean(),
                  sidebarWidth: z.number().min(240).max(460),
                  assistantWidth: z.number().min(240).max(460),
                  ui: z
                    .object({
                      accent: z.enum(["violet", "blue", "green", "amber"]),
                      density: z.enum(["comfortable", "compact"]),
                      editorFont: z.enum(["serif", "sans", "mono"]),
                      lineHeight: z.number().min(1.4).max(2.6),
                      assistantPosition: z.enum(["left", "right"]),
                      toolbar: z.boolean(),
                      proseWidth: z.enum(["legacy", "32", "40", "48", "fluid"]),
                      textFocus: z.enum(["none", "paragraph", "sentence"]),
                      typewriter: z.boolean(),
                      progressVisible: z.boolean().optional(),
                      navigationLabels: z.boolean().optional(),
                      commandHints: z.boolean().optional(),
                      reduceMotion: z.boolean().optional(),
                      custom: customUISettingsSchema.optional(),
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
                        .max(9),
                    })
                    .strict(),
                })
                .strict(),
            })
            .strict()
            .optional(),
        })
        .strict(),
      restore_from_revision: revisionSchema.optional(),
      validation_revision: revisionSchema.optional(),
      acknowledge_changes: z.boolean().optional(),
    })
    .strict(),
  "extension.proposals.list": z
    .object({
      project_id: uuid,
      offset: z.number().int().min(0).max(1000).optional(),
      limit: z.number().int().min(1).max(50).optional(),
      revision: revisionSchema.optional(),
    })
    .strict(),
  "extension.proposal.get": z
    .object({ project_id: uuid, proposal_id: uuid })
    .strict(),
  "extension.proposal.decide": z
    .object({
      project_id: uuid,
      proposal_id: uuid,
      proposal_digest: revisionSchema,
      revision: revisionSchema,
      decision: z.enum(["apply", "reject"]),
      approved: z.literal(true),
    })
    .strict(),
  "extension.proposal.interrupt": z
    .object({
      project_id: uuid,
      proposal_id: uuid,
      proposal_digest: revisionSchema,
      current_revision: z.string().max(64),
      approved: z.literal(true),
    })
    .strict(),
  "writing.memory.propose": z
    .object({
      project_id: uuid,
      revision: z.string().max(64),
      entry: z.record(z.unknown()),
    })
    .strict(),
  "writing.memory.decide": z
    .object({
      project_id: uuid,
      revision: z.string().max(64),
      memory_id: uuid,
      decision: z.enum(["accepted", "rejected", "revoked"]),
    })
    .strict(),
  "writing.memory.context": z
    .object({ project_id: uuid, node_ids: z.array(uuid).max(10000) })
    .strict(),
  "metadata.schema.get": z.object({ project_id: uuid }),
  "metadata.schema.set": z
    .object({
      project_id: uuid,
      revision: z.string().max(64),
      fields: z.array(z.record(z.unknown())).max(64),
    })
    .strict(),
  "metadata.update": doc
    .extend({ revision: z.string().max(64), values: z.record(z.unknown()) })
    .strict(),
  "collections.save": z
    .object({
      project_id: uuid,
      revision: z.string().max(64),
      collection: z.record(z.unknown()),
    })
    .strict(),
  "collections.query": z
    .object({
      project_id: uuid,
      collection_id: uuid.optional(),
      predicate: z.record(z.unknown()).optional(),
    })
    .strict(),
  "collections.delete": z
    .object({
      project_id: uuid,
      revision: z.string().max(64),
      collection_id: uuid,
    })
    .strict(),
  "milestone.list": z.object({ project_id: uuid }),
  "milestone.unpin": z
    .object({ project_id: uuid, milestone_id: uuid, revision: revisionSchema })
    .strict(),
  "milestone.gc": projectRequest,
  "milestone.read": doc.extend({ milestone_id: uuid }).strict(),
  "milestone.context": z
    .object({
      project_id: uuid,
      milestone_id: uuid,
      section: z.string().max(100).optional(),
      offset: z.number().int().min(0).max(24000000).optional(),
      limit: z.number().int().min(1).max(16000).optional(),
    })
    .strict(),
  "milestone.preflight": z
    .object({ project_id: uuid, milestone_id: uuid })
    .strict(),
  "milestone.context.changes": z
    .object({
      project_id: uuid,
      milestone_id: uuid,
      group: z.enum([
        "relationships",
        "events",
        "scene_cards",
        "knowledge",
        "cards",
        "links",
        "foreshadows",
      ]),
      offset: z.number().int().min(0).max(10000).optional(),
      limit: z.number().int().min(1).max(50).optional(),
      comparison_revision: revisionSchema.optional(),
    })
    .strict(),
  "milestone.create": z
    .object({
      project_id: uuid,
      name: z.string().min(1).max(256),
      note: z.string().max(16384).optional(),
      node_id: uuid.optional(),
      structure_revision: revisionSchema,
      document_revisions: z.record(revisionSchema),
    })
    .strict(),
  "milestone.restore": z
    .object({
      project_id: uuid,
      milestone_id: uuid,
      preflight_revision: revisionSchema,
      operation_id: uuid.optional(),
      recheck_node_ids: z.array(uuid).max(10000).optional(),
      structure_revision: revisionSchema,
      document_revisions: z.record(revisionSchema),
    })
    .strict(),
  "milestone.recover": z.object({ project_id: uuid }),
  "writing.goals.get": z.object({ project_id: uuid }),
  "revision.report.preview": revisionReportSchema.strict(),
  "revision.report.save": revisionReportSchema
    .extend({
      report_id: uuid,
      preview_digest: revisionSchema,
    })
    .strict(),
  "revision.report.list": projectRequest,
  "revision.report.read": z
    .object({ project_id: uuid, report_id: uuid })
    .strict(),
  "revision.progress.snapshot": projectRequest,
  "revision.progress.days": z
    .object({
      project_id: uuid,
      local_date: z
        .string()
        .regex(/^\d{4}-\d{2}-\d{2}$/)
        .optional(),
      offset: z.number().int().min(0).max(1000).optional(),
    })
    .strict(),
  "revision.disagreement.preview": disagreementSchema.strict(),
  "revision.disagreement.propose": disagreementSchema
    .extend({ memory_id: uuid, preview_digest: revisionSchema })
    .strict(),
  "revision.progress.record": z
    .object({
      project_id: uuid,
      operation_id: uuid,
      annotations_revision: z.union([z.literal(""), revisionSchema]),
      tasks_digest: revisionSchema,
      condition: z.string().min(1).max(8192),
      condition_met: z.boolean(),
      resolved_ids: z.array(uuid).max(128),
      held_ids: z.array(uuid).max(128),
      task_ids: z.array(uuid).max(128),
    })
    .strict(),
  "writing.goals.set": z
    .object({
      project_id: uuid,
      revision: z.string().max(64),
      data: z.record(z.unknown()),
    })
    .strict(),
  "writing.progress.query": z
    .object({
      project_id: uuid,
      from: z.string().max(10).optional(),
      to: z.string().max(10).optional(),
    })
    .strict(),
  "writing_task.plan": z
    .object({
      project_id: uuid,
      task_id: uuid,
      goal: z.string().min(1).max(4096),
      scope: z.array(uuid).min(1).max(10000),
      steps: z.array(z.string().min(1).max(512)).min(1).max(32),
      parent_session_id: uuid.optional(),
    })
    .strict(),
  "writing_task.list": z.object({ project_id: uuid }),
  "artifact.retention.list": projectRequest,
  "artifact.retention.report": z
    .object({ project_id: uuid, artifact_id: uuid.optional() })
    .strict(),
  "artifact.retention.update": z
    .object({
      project_id: uuid,
      artifact_id: uuid,
      revision: z.string().max(64),
      kind: z.enum(["annotation", "milestone"]),
      anchor_id: uuid,
      anchor_revision: z.string().regex(/^[a-f0-9]{64}$/),
      protect: z.boolean(),
    })
    .strict(),
  "artifact.gc": projectRequest,
  "artifact.list": z
    .object({
      project_id: uuid,
      task_id: uuid,
      node_ids: z.array(uuid).min(1).max(128),
    })
    .strict(),
  "artifact.describe": z
    .object({
      project_id: uuid,
      task_id: uuid,
      node_ids: z.array(uuid).min(1).max(128),
      artifact_id: uuid,
    })
    .strict(),
  "artifact.read_page": z
    .object({
      project_id: uuid,
      task_id: uuid,
      node_ids: z.array(uuid).min(1).max(128),
      artifact_id: uuid,
      page: z.number().int().min(0).max(4095),
    })
    .strict(),
  "writing_task.get": z.object({ project_id: uuid, task_id: uuid }).strict(),
  "writing_task.sources.get": z
    .object({ project_id: uuid, task_id: uuid, step_id: uuid })
    .strict(),
  "writing_task.sources.update": z
    .object({
      project_id: uuid,
      task_id: uuid,
      step_id: uuid,
      revision: z.string().max(64),
      task_revision: revisionSchema,
      operation_id: uuid,
      sources: z
        .array(
          z
            .object({ source_id: uuid, source_revision: revisionSchema })
            .strict(),
        )
        .max(32),
    })
    .strict(),
  "sources.catalog": z
    .object({
      project_id: uuid,
      query: z.string().max(256),
      offset: z.number().int().min(0).max(5000),
      limit: z.number().int().min(1).max(16),
      research_revision: revisionSchema.optional(),
    })
    .strict(),
  "sources.read": z
    .object({
      project_id: uuid,
      source_id: uuid,
      source_revision: revisionSchema,
    })
    .strict(),
  "writing_task.resume": z
    .object({
      project_id: uuid,
      task_id: uuid,
      revision: z.string().max(64),
      node_ids: z.array(uuid).min(1).max(10000).optional(),
    })
    .strict(),
  "writing_task.answer": z
    .object({
      project_id: uuid,
      task_id: uuid,
      revision: z.string().max(64),
      question_id: uuid,
      answer_id: uuid,
      answer: z.string().min(1).max(4096),
    })
    .strict(),
  "writing_task.cancel": z
    .object({ project_id: uuid, task_id: uuid, revision: z.string().max(64) })
    .strict(),
  "writing_task.finish": z
    .object({ project_id: uuid, task_id: uuid, revision: revisionSchema })
    .strict(),
};
