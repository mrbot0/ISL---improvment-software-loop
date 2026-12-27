/** The kinds of difference the server finds in what the code offers to others, in words. */
export const DIFFERENCE = {
  'route-removed': 'Address removed', 'route-moved': 'Address served by another file', 'route-added': 'New address',
  'mount-removed': 'Group of addresses removed', 'mount-added': 'New group of addresses',
  'module-removed': 'File removed', 'module-added': 'New file',
  'exports-removed': 'Names no longer available', 'exports-added': 'New names available',
  'table-dropped': 'Table removed', 'table-added': 'New table',
  'column-dropped': 'Column removed', 'column-added': 'New column', 'column-type-changed': 'Column of another type',
  'column-now-required': 'Column now required', 'column-now-optional': 'Column now optional',
  'enum-removed': 'List of values removed', 'enum-values-removed': 'Values removed', 'enum-values-added': 'New values',
  'graphql-type-removed': 'GraphQL type removed', 'graphql-fields-removed': 'GraphQL fields removed', 'graphql-type-added': 'New GraphQL type',
};
