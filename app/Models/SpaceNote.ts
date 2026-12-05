import { defineModel } from '@stacksjs/orm'
import { schema } from '@stacksjs/validation'

/**
 * Per-Space quick note / scratchpad (Arc Notes/Easel spirit), kept in
 * `Browser.sqlite` by `app/Desktop/notes.ts`.
 */
export default defineModel({
  name: 'SpaceNote',
  table: 'space_notes',
  primaryKey: 'id',
  autoIncrement: true,

  indexes: [
    { name: 'space_notes_space_unique', columns: ['space'], unique: true },
  ],

  attributes: {
    space: {
      required: true,
      fillable: true,
      validation: { rule: schema.string().max(64) },
    },
    body: {
      fillable: true,
      default: '',
      validation: { rule: schema.string().max(200000) },
    },
    updatedAt: {
      fillable: true,
      default: 0,
      validation: { rule: schema.number().min(0) },
    },
  },
})
