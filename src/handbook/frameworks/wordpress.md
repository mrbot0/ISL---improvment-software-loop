---
title: WordPress plugins and themes
about: Who may do it, what goes into the database and into the page, queries, hooks, REST and blocks, up to 7.2.
language: php, javascript, typescript
uses: wordpress, wp-content, wp-config.php, wp-includes, functions.php, block.json, theme.json, @wordpress/scripts, @wordpress/blocks, @wordpress/element, @wordpress/data, wp-cli.yml, phpcs.xml.dist, wpackagist-plugin, woocommerce, johnpbloch/wordpress
checked: 2026-12
versions: 7.2 is the newest (December 2026). It runs from PHP 7.4 and MySQL 5.5.5, PHP 8.3 is advised. Read “Requires at least” and “Requires PHP” in the header of the plugin before using anything newer.
---
A plugin runs in the same process, with the same database and the same global names as all the others, on versions of PHP that its
author does not choose. Every function that is reachable from outside must itself ask who is calling, clean the input and escape the output.

## Who may do it: capability and nonce
kind: security
when: admin-ajax.php, add_action, current_user_can, check_ajax_referer, wp_verify_nonce, wp_nonce_field, admin-post.php, register_rest_route, permission_callback, is_admin(, __return_true, admin_init, wp_send_json_success, wp_die
- A nonce proves that the request started from a page of the site; it does not say that the user may do it. Both are needed: `check_admin_referer('delete_x')` and `current_user_can('delete_post', $id)`.
- `is_admin()` is true for any request to the admin area, `admin-ajax.php` included, also from a visitor. It is not a check of permission.
- A handler on `wp_ajax_foo` can be called by every registered user, subscribers included; on `wp_ajax_nopriv_foo` by everybody. Without `current_user_can` it is a finding.
- The same for functions on `admin_init`, `init` or `admin_post_...` that read `$_GET` or `$_POST` and change something.
- Capabilities with the object, `edit_post` and the id, not only `edit_posts`, which every contributor has. Never the name of a role.
- REST: `permission_callback` is obligatory, and `__return_true` is only for what is public. Give `args` with `sanitize_callback` and `validate_callback`, or a `schema`.
- Cookie authentication on REST needs the nonce `wp_rest` in `X-WP-Nonce`: without it the user counts as not signed in.
- Everything ends with `wp_die()`, `wp_send_json_success()` or `exit` after `wp_safe_redirect()`. Without `exit` the code below runs.
- `if ( ! defined( 'ABSPATH' ) ) exit;` at the top of files that do something when they are loaded.

## Input, output and SQL
kind: security
when: $wpdb, prepare(, esc_html, esc_attr, esc_url, wp_kses, sanitize_text_field, wp_unslash, $_POST, $_GET, $_REQUEST, echo, unserialize, maybe_unserialize, wp_remote_get, wp_handle_upload, shortcode
- WordPress adds backslashes to `$_GET`, `$_POST`, `$_COOKIE`, `$_SERVER`: first `wp_unslash()`, then sanitize: `sanitize_text_field( wp_unslash( $_POST['name'] ?? '' ) )`.
- Sanitize on entry by type (`absint`, `sanitize_key`, `sanitize_email`, `esc_url_raw`), escape on the way out, at the last moment, by place: `esc_html`, `esc_attr`, `esc_url`, `wp_kses_post`. Text from the database, options and translations included: `esc_html__()`, `esc_html_e()`.
- `sanitize_text_field` is not an escape: a quote passes and breaks out of an attribute.
- `$wpdb->prepare( "SELECT * FROM {$wpdb->prefix}x WHERE id = %d AND name = %s", $id, $name )`. No quotes around `%s`. Names of columns and tables with `%i` (6.2+). `prepare` on a string that already has the variable joined protects nothing.
- `LIKE`: `$wpdb->prepare( '... LIKE %s', '%' . $wpdb->esc_like( $q ) . '%' )`. `esc_sql` does not protect a value without quotes.
- Attributes of shortcodes and blocks come from authors, who are not allowed to write scripts: escape them.
- Data for a script: `wp_add_inline_script( 'x', 'const X = ' . wp_json_encode( $data, JSON_HEX_TAG ), 'before' )`, not values joined into JavaScript.
- `unserialize` on data from outside creates objects: use JSON. For addresses given by users `wp_safe_remote_get()`.
- Files go through `wp_handle_upload()` or `media_handle_upload()`, which check type and name.

## Queries and speed
kind: performance
when: WP_Query, get_posts, posts_per_page, meta_query, query_posts, get_option, update_option, autoload, set_transient, wp_cache_get, get_post_meta, no_found_rows, pre_get_posts, wp_schedule_event
- `posts_per_page => -1` loads all the posts: put a number. `no_found_rows => true` when there are no pages; `fields => 'ids'` when only ids are needed.
- `meta_query` and `orderby => meta_value` read a table of text without a useful index. What is searched often belongs in a taxonomy or in a table of its own.
- `query_posts()` never. To change the main query: `pre_get_posts` with `$query->is_main_query() && ! is_admin()`. After a loop of your own `wp_reset_postdata()`.
- Options with autoload are read at every request: `update_option( 'x', $v, false )` for large or rare ones. No growing log in an option.
- `get_transient` returns `false` when it is missing: compare with `===`. A transient may disappear at any time, and without a persistent object cache it lives in the options table.
- A call to another server never during the building of a page: cron or an answer kept in a transient, with `timeout` (5 seconds by default) and `is_wp_error()`.
- WP-Cron runs only when somebody visits and can run twice: check `wp_next_scheduled()` before scheduling, and remove the event at deactivation.
- Load scripts and styles only where they are needed, with `wp_enqueue_script` and `array( 'strategy' => 'defer' )` (6.3+). For blocks, `viewScript` in `block.json` does it.

## Structure of a plugin
kind: idiom
when: register_activation_hook, dbDelta, uninstall.php, load_plugin_textdomain, __(, plugins_loaded, class_exists, switch_to_blog, namespace, add_filter, WP_Error, register_post_type
- All global names with a prefix or in a namespace: functions, options, hooks, handles of scripts, tables, REST routes.
- A filter must always return a value, also in the branch that does nothing: otherwise the content becomes empty.
- Nothing runs when the file is loaded: hooks only. Translations from `init` on: since 6.7 earlier use gives a notice.
- Functions of WordPress return `WP_Error` and do not throw: `is_wp_error( $r )` after `wp_insert_post( $a, true )`, `wp_remote_*`, `get_terms`. `get_post_meta( $id, $k, true )` gives an empty string when it is missing.
- Activation does not run when a plugin is updated: keep the version of the schema in an option and compare it at `plugins_loaded`. `dbDelta` wants each column on its line and two spaces after `PRIMARY KEY`.
- `register_post_type` on `init` at each request; `flush_rewrite_rules()` only at activation.
- `uninstall.php` removes options and tables; deactivation removes nothing.
- Dates: `wp_date()` and `current_datetime()`; `current_time( 'timestamp' )` is not a Unix time.
- Hooks of others are not changed in core files or in the theme that came from outside: use a child theme or a plugin.

## Blocks and the editor
kind: web
when: block.json, registerBlockType, register_block_type, useBlockProps, save, render_callback, InnerBlocks, wp-scripts, useSelect, apiFetch, viewScriptModule, theme.json, metabox
- `block.json` is the one description, with `"apiVersion": 3`; `register_block_type( __DIR__ . '/build/x' )` in PHP. From 7.1 the post editor always runs in an iframe: blocks must take `document` from their element (`ref.current.ownerDocument`), and styles must come from `block.json`.
- Changing what `save` returns makes the existing posts “invalid”: add the old version to `deprecated`, or make the block dynamic with `render` in PHP and `save: () => null`.
- In `render.php` use `get_block_wrapper_attributes()` and escape every attribute.
- `useSelect( ( select ) => select( 'core' ).getEntityRecord( ... ), [ id ] )`: with the list of dependencies, and without building new objects inside, or it renders without end.
- `apiFetch` adds the nonce by itself; plain `fetch` does not.
- Build with `@wordpress/scripts`: it leaves out React and the `@wordpress/*` packages and writes `index.asset.php`, to be used for dependencies and version.
- Colours and spaces from `theme.json` and its variables, not fixed in the block.

## Checks and changes
kind: tooling
when: phpcs, WPCS, WP_DEBUG, WP_UnitTestCase, wp-env, wp-cli, plugin-check, Tested up to, wp_get_abilities, wp_register_ability, wp_check_password
- `phpcs --standard=WordPress-Extra` with `testVersion` of PHPCompatibilityWP set to the lowest PHP declared; the `plugin-check` plugin before publishing.
- Try with `WP_DEBUG` and `SCRIPT_DEBUG` on: most notices are real faults with PHP 8. `wp-env start` gives a clean site.
- `WP_UnitTestCase` undoes the database after each test; `self::factory()->post->create()`. Test AJAX and REST as a subscriber and as a visitor.
- 6.8: passwords are kept with bcrypt: use `wp_check_password()`, do not compare the stored text. 6.9: Abilities API, functions with a schema and a permission that other programs can call: `permission_callback` as strict as for REST.
