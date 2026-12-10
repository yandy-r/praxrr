export type TrashGuideTransformErrorCode =
  'arr_type_mismatch' | 'identity_collision' | 'unsupported_spec_implementation' | 'ambiguous_mapping';

export class TrashGuideTransformError extends Error {
  readonly code: TrashGuideTransformErrorCode;

  constructor(code: TrashGuideTransformErrorCode, message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = 'TrashGuideTransformError';
    this.code = code;
  }
}
