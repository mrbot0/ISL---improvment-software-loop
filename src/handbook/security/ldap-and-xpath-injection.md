---
title: LDAP and XPath injection
about: Values from outside inside directory filters, distinguished names and XPath or XQuery expressions, and the sign-in with an empty password.
group: injection
cwe: 90, 643, 652
owasp: A05:2025
checked: 2026-12
---
Two small query languages found mostly in company software: sign-in against a directory, reading of XML messages. Few libraries
make the safe way obvious, and the classic fault of both, a sign-in that says yes, is often not an injection at all.

## What goes wrong
kind: danger
- A filter such as `(&(uid=NAME)(userPassword=PASS))` or `//user[name='NAME' and pass='PASS']` with joined values becomes true for somebody else when the value closes the condition and opens another.
- `*` alone, a character people forget, matches everyone: the search returns the first of the list, and the code takes it for the right one.
- In a distinguished name (`uid=NAME,ou=people,dc=…`) a comma or a `+` moves the search or the bind to another branch of the directory.
- Empty password: by the LDAP protocol a bind with a name and no password is an anonymous sign-in, and many servers answer success. The code that only looks at “did the bind succeed” lets anybody in as anybody.
- XPath has no permissions inside a document: who can change the expression reads the whole file, other users and secrets included. XPath 2 and 3 and XQuery can also read other files and addresses (`doc()`).
- Severity: critical in a sign-in or where groups and roles are read; high in searches of people; medium on a document that has nothing private.

## How to recognise it in the code
kind: signs
when: ldap, ldapjs, ldapts, ldap3, search_s, search_ext_s, simple_bind_s, ldap_search, ldap_bind, DirContext, InitialDirContext, LdapTemplate, DirectorySearcher, DirectoryEntry, SearchRequest, ldap.NewSearchRequest, Net::LDAP, searchFilter, sAMAccountName, memberOf, xpath, selectNodes, SelectSingleNode, XPathExpression, DOMXPath, etree.XPath, findall(, XQuery
- A filter or a name built by joining: `"(uid=" + user + ")"`, `f"(&(objectClass=person)(mail={mail}))"`, `"uid=%s,ou=people"`.
- An XPath text with quotes around a value: `"//order[@id='" + id + "']"`.
- One function of escaping used for both filters and names: the rules are different, `( ) * \` and NUL in a filter, `, + " \ < > ; = #` and spaces at the ends in a name.
- The bind called without checking that the password is not empty.
- The first result of a search taken without checking that there is exactly one.
- Settings where the filter is a text with a placeholder: `(uid={0})` is safe only if who fills it escapes. Look for the code that replaces.

## The safe way in a directory
kind: safe
when: ldap, bind, filter, escape_filter_chars, LdapEncoder, ldap_escape, EscapeFilter, sAMAccountName, dn, active directory
- Build the filter with the objects or the parameters of the library. If there are none, escape every value with the function for filters, and every piece of a name with the one for names.
- Check the shape of the name of the user before: letters, digits, `.`, `_`, `-`, `@`, and a length. It refuses `*` before any escaping.
- Order of a sign-in: refuse an empty password; bind with the account of the application, which can only read; search for the name; require exactly one result; bind again with the name found and the password given.
- Never compare a password inside a filter. Never use a bind of the user for more than this check.
- `ldaps://` or StartTLS, with the certificate verified. A limit on results and on time.

### for: java, kotlin, scala, groovy
```java
var found = ctx.search("ou=people,dc=example,dc=com", "(uid={0})", new Object[] { uid }, controls);
```
The form with `Object[]` escapes; `search(name, filter, controls)` with a joined filter does not. For names `Rdn.escapeValue`, or `new LdapName(base).add(new Rdn("uid", uid))`. Spring LDAP: `query().where("uid").is(uid)`, `LdapNameBuilder`, `LdapEncoder.filterEncode`.

### for: python
```python
found = conn.search_ext_s(base, ldap.SCOPE_SUBTREE, filter_format("(uid=%s)", [uid]), sizelimit=2)   # ldap.filter
```
ldap3: `ldap3.utils.conv.escape_filter_chars` and `ldap3.utils.dn.escape_rdn`. With python-ldap an empty password in `simple_bind_s` gives an anonymous bind and no exception.

### for: javascript, typescript
```js
const filter = new EqualityFilter({ attribute: 'uid', value: uid });   // ldapts
const { searchEntries } = await client.search(base, { scope: 'sub', filter, sizeLimit: 2 });
```
`ldapjs` is no longer maintained: propose `ldapts`. A filter given as text is parsed, so a joined value is code.

### for: csharp, fsharp, vbnet
`DirectorySearcher.Filter` and `SearchRequest` take a text and have no parameters: write one function that replaces `\` first and then `*`, `(`, `)`, NUL with `\5c`, `\2a`, `\28`, `\29`, `\00`, and use it everywhere. To verify a password in Active Directory `PrincipalContext.ValidateCredentials`, after refusing an empty one.

### for: go
```go
req := ldap.NewSearchRequest(base, ldap.ScopeWholeSubtree, ldap.NeverDerefAliases, 2, 5, false, "(uid="+ldap.EscapeFilter(uid)+")", []string{"dn"}, nil)
```
`ldap.EscapeDN` (go-ldap v3) for the pieces of a name. `Bind` of that library refuses an empty password by itself; check it all the same.

### for: php
```php
if ($password === '') { return false; }
$filter = '(uid=' . ldap_escape($uid, '', LDAP_ESCAPE_FILTER) . ')';
$dn = 'uid=' . ldap_escape($uid, '', LDAP_ESCAPE_DN) . ',ou=people,dc=example,dc=com';
```

### for: ruby
```ruby
filter = Net::LDAP::Filter.equals("uid", uid)   # escapes; Filter.eq does not, because it accepts *
```

## The safe way with XPath
kind: safe
when: xpath, XPath, DOMXPath, etree, lxml, nokogiri, SelectSingleNode, XPathFactory, XsltArgumentList, saml, xml signature
- Keep the expression constant and give the value as a variable of XPath, where the library has them.
- Where there are none: select the elements with a constant expression and compare the value in the code. It is a little slower and has nothing to escape.
- Quoting by hand is not simple: XPath 1.0 has no way to escape a quote inside a text, it takes `concat()`.
- Check the shape first: an identifier made only of letters, digits and `-` cannot leave the quotes.
- In SAML and in signed documents take the element that the signature covers, by its reference, and not the first that `//Assertion` finds.

### for: python
```python
hits = tree.xpath("//order[@id = $id]", id=order_id)   # lxml
```
`ElementTree.findall` has no variables: go through the elements and compare `el.get("id") == order_id`.

### for: java, kotlin, scala, groovy
```java
xpath.setXPathVariableResolver(q -> "id".equals(q.getLocalPart()) ? orderId : null);
var node = (Node) xpath.evaluate("//order[@id = $id]", doc, XPathConstants.NODE);
```

### for: csharp, fsharp, vbnet
```csharp
var order = doc.Descendants("order").SingleOrDefault(o => (string?)o.Attribute("id") == orderId);
```
LINQ to XML instead of `SelectSingleNode($"//order[@id='{orderId}']")`; variables of XPath need an `XsltContext` of your own.

### for: php
`DOMXPath::quote($v)` (8.4+) makes a correct literal. Before: go through the nodes of a constant expression and compare with `===`.

### for: ruby
```ruby
doc.at_xpath("//order[@id = $id]", nil, { id: order_id })   # Nokogiri: namespaces, then variables
```

### for: javascript, typescript
With the package `xpath`: `xpath.parse('//order[@id = $id]').select({ node: doc, variables: { id } })`. In the browser compare in the code, or `CSS.escape` with `querySelector`.

### for: go
antchfx/xpath has no variables: select `//order` and compare `SelectAttr("id")` in the code.

## How to prove it
kind: check
when: test, security, ldap, login, xpath, sign in
- Sign-in with a right name and an empty password, and with a password of one space: refused. This is the first test to write.
- Name `*`, name `a*`, name `)(x=`: refused or not found, never the first person of the list, never an error of the server that repeats the filter.
- A person whose name has parentheses, a comma or an accent (`Rossi, Anna (ext)`) must be found: it proves that the values are escaped and not cut.
- For XPath: a value with `'`, one with `"`, one with both: no result and no error.
- Run them on a real directory in a container (OpenLDAP, 389 Directory Server), because fakes do not repeat the anonymous bind.

## What looks like it and is not
kind: not
- Filters and expressions made of constants, or with a number or a UUID already parsed.
- `findall` and `find` on lists, `querySelector` with constants, XPath in the tests of an interface.
- Spring Security with `userSearchFilter("(uid={0})")` or `userDnPatterns`: the framework escapes the value. Check only that nobody joins something more into the pattern.
