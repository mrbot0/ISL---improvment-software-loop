---
title: XML external entities
about: XML that makes the parser read files, call addresses or fill the memory: which parsers do it today, the settings to close them, language by language.
group: files
cwe: 611, 776, 827, 91
owasp: A02:2025
checked: 2026-12
---
At the top of an XML document a DTD can be written, and a DTD can say “this entity is the content of that file”. Nearly nobody needs it.
Many parsers of today no longer obey by default; those of Java, those based on libxml2 with certain options, and old versions still do.

## What goes wrong
kind: danger
- The content of a file of the server ends in a field, and comes back in the answer, in an error message or in a request towards the outside.
- The parser calls addresses: internal services and cloud metadata, as in a request forged from the server.
- Entities made of entities: one KB becomes gigabytes in memory (“billion laughs”). It happens also without external files.
- XML is found where nobody looks for it: SVG, DOCX, XLSX, ODT, SAML, SOAP, RSS, sitemaps, settings, XMP in pictures, office imports, and JSON endpoints that also accept `Content-Type: application/xml`.
- Relatives: `XInclude`, `schemaLocation` in a schema, `document()` and extension functions in XSLT. A style sheet from outside is a program.
- Severity: critical or high if files or internal addresses can be read, more without sign-in (SAML); medium if it only stops the service.

## How to recognise it in the code
kind: signs
when: DocumentBuilderFactory, SAXParserFactory, XMLInputFactory, TransformerFactory, SchemaFactory, SAXBuilder, SAXReader, XMLReader, Unmarshaller, XmlDocument, XmlTextReader, XmlReaderSettings, DtdProcessing, XmlUrlResolver, lxml, etree.parse, etree.fromstring, XMLParser, resolve_entities, minidom, xml.sax, simplexml_load_string, DOMDocument, LIBXML_NOENT, LIBXML_DTDLOAD, Nokogiri, NOENT, libxmljs, noent, DOCTYPE, ENTITY, saml, soap
- In Java and Kotlin a factory created and used without settings: it obeys the DTD.
- Options that switch on the substitution, often taken for the contrary because of the name: `LIBXML_NOENT` in PHP, `noent` in Ruby, Node and C mean “put the content in place of the entity”.
- `resolve_entities=True`, `load_dtd=True`, `no_network=False` in lxml; `XmlResolver = new XmlUrlResolver()` and `DtdProcessing.Parse` in .NET.
- Only one of the parsers protected: the project has a function for DOM, and the import of StAX or JAXB next to it goes on its own.
- The check that looks for `<!DOCTYPE` in the text: another encoding (UTF-16) passes.
- XSLT or a schema chosen by who sends the document.

## The safe way
kind: safe
when: xml, parser, dtd, doctype, entity, defusedxml, secure processing, FEATURE_SECURE_PROCESSING, resolver, svg, soap, saml, xslt
- Refuse the DTD altogether: it closes external entities and bombs together. If old documents need it, allow it without external entities and without external DTD.
- One function of the project that creates the parser with the right settings, used by all; the direct factories forbidden with a rule.
- Limit on the size before parsing, and no access to the network from who parses, where possible.
- If JSON is enough, do not accept XML: remove the converter that the framework added by itself.
- SAML, SOAP, office documents: maintained libraries, at the newest version. Do not write them.
- Never apply an XSLT from outside. For your own, external access switched off.
- When you write XML use the library: joining text opens the way to new elements.

### for: java, kotlin, scala, groovy
```java
var f = DocumentBuilderFactory.newInstance();                 // SAXParserFactory: the same feature
f.setFeature("http://apache.org/xml/features/disallow-doctype-decl", true);
f.setXIncludeAware(false);
var stax = XMLInputFactory.newInstance();
stax.setProperty(XMLInputFactory.SUPPORT_DTD, false);
var t = TransformerFactory.newInstance();                     // SchemaFactory: setProperty with the same names
t.setAttribute(XMLConstants.ACCESS_EXTERNAL_DTD, "");
t.setAttribute(XMLConstants.ACCESS_EXTERNAL_STYLESHEET, "");
```
`FEATURE_SECURE_PROCESSING` alone does not refuse the DOCTYPE: it stops external files in the parser of the JDK, not in a Xerces found among the dependencies. JAXB: `unmarshal` of an `XMLStreamReader` made with the factory above, not of a stream. dom4j `SAXReader` and JDOM `SAXBuilder` have the same `setFeature`. If a feature is not known an exception arrives: let it stop the start, do not swallow it. In Kotlin on the server the factories are the same.

### for: csharp, fsharp, vbnet
```csharp
var settings = new XmlReaderSettings { DtdProcessing = DtdProcessing.Prohibit, XmlResolver = null, MaxCharactersInDocument = 10_000_000 };
using var reader = XmlReader.Create(stream, settings);
var doc = XDocument.Load(reader);
```
These are the defaults of `XmlReader` in .NET; look for who changes them. `XmlDocument` does not resolve by default since .NET Framework 4.5.2, before it did. `XmlTextReader` reads the DTD: replace it. XSLT: `new XsltSettings(enableDocumentFunction: false, enableScript: false)`.

### for: python
```python
from defusedxml.ElementTree import fromstring
root = fromstring(data, forbid_dtd=True)
parser = etree.XMLParser(resolve_entities=False, no_network=True, load_dtd=False)   # lxml
```
The modules of the standard library do not read external entities; against bombs they depend on the expat they are linked to (2.4.1 and later limits them). lxml before version 5 put external files in place of the entities by default. `huge_tree=True` takes away the limits.

### for: php
From libxml2 2.9 external entities are not loaded unless asked: the hole is `LIBXML_NOENT`, `LIBXML_DTDLOAD`, `substituteEntities = true`. Take those options away; from 8.4 `LIBXML_NO_XXE` exists for who needs `NOENT`. `libxml_disable_entity_loader(true)` is only for PHP before 8.0 (deprecated after). For SOAP, `cache_wsdl` and a WSDL that comes from your own disk.

### for: ruby
```ruby
doc = Nokogiri::XML(data) { |c| c.strict.nonet }
```
The defaults of Nokogiri do not substitute entities: look for `noent`, `dtdload` and `Nokogiri::XML::ParseOptions` with those values. `Hash.from_xml` in Rails and REXML: kept current, with a limit on the size.

### for: javascript, typescript
`xml2js`, `sax`, `fast-xml-parser`, `@xmldom/xmldom` do not read files; keep them current for the faults on entities (`processEntities: false` in fast-xml-parser if they are not needed). `libxmljs` and its derivatives with `{ noent: true }` do: take it away. In the browser `DOMParser` does not load external entities, but an SVG put in the page runs scripts. For SAML: `@node-saml/node-saml` at the newest version.

### for: go
`encoding/xml` knows no external entities and gives an error on the unknown ones; it needs a limit: `io.LimitReader`. The hole is in who uses libxml2 through C, or in `Decoder.Entity` filled from outside.

### for: c, cpp, objc, swift
libxml2: no `XML_PARSE_NOENT`, no `XML_PARSE_DTDLOAD`, no `XML_PARSE_HUGE`; `XML_PARSE_NONET`. In Foundation `XMLParser.shouldResolveExternalEntities` is false: leave it so.

## How to prove it
kind: check
when: test, security, xml, svg, soap, saml, import
- In the test create a temporary file with a mark inside, and a document that calls it: `<!DOCTYPE a [<!ENTITY e SYSTEM "file:///…/mark.txt">]><a>&e;</a>`. The result is an error, or a text without the mark.
- The same with an address towards a local server that counts the calls: zero. Try it in the DTD too: `<!DOCTYPE a SYSTEM "http://127.0.0.1:PORT/x.dtd">`.
- Entities one inside the other, five levels of ten: refused, without growth of memory. Do not write more levels in a test.
- One test for each kind of parser found in the project, and one for each entrance: upload of SVG and DOCX, SOAP, SAML, import, API called with `Content-Type: application/xml`.
- Good documents of the partners must still pass: if one has a DTD, it is here that one finds out.

## What looks like it and is not
kind: not
- Parsers that do not read external entities, with the default settings: Go, `XmlReader` of .NET, `DOMParser`, `ElementTree` with an updated expat. Say what remains: the limit on the size.
- XML of the project itself: settings, resources of Android, files of build.
- Code that only writes XML with a library.
- `FEATURE_SECURE_PROCESSING` together with the refusal of the DOCTYPE: enough, there is nothing to add.
