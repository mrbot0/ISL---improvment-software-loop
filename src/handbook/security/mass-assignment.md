---
title: Mass assignment
about: A whole request copied into an object or a row, so that the sender also sets role, owner, price or state. And its mirror, answers with every field.
group: access
cwe: 915, 213, 200
owasp: A01:2025, API3:2023
checked: 2026-12
---
Frameworks offer to fill an object from a request in one line. The line is right on the day it is written; the hole opens months later,
when somebody adds the column `is_admin` to the table and nobody thinks of the line.

## What goes wrong
kind: danger
- Fields that the form does not show arrive all the same: `role`, `isAdmin`, `ownerId`, `tenantId`, `price`, `discount`, `balance`, `status`, `emailVerified`, `createdAt`, `passwordHash`.
- `id` in the body: some libraries then update another row, or create one with a chosen key.
- Nested objects: `{"team": {"connect": {"id": 7}}}` or `items_attributes` change relations and the rows of others.
- The mirror: `res.json(user)` sends what the table has, hashes, tokens and internal notes included, and every column added later.
- Severity: critical when a role, a customer or an amount can be set; high when the owner can; low when only harmless fields can be written.

## How to recognise it in the code
kind: signs
when: req.body, Object.assign(, new User(req.body, findByIdAndUpdate, data: req.body, request.POST, request.json, **data, setattr(, __all__, model_dump, @ModelAttribute, BeanUtils.copyProperties, readValue, TryUpdateModelAsync, [Bind, _mapper.Map, params.permit!, .permit(, update_attributes, assign_attributes, $request->all(), $guarded, unguard, forceFill, ShouldBindJSON, BindJSON, json.NewDecoder, Updates(, ->fill(
- The body given whole to the function that creates or updates.
- The class of the table used as type of the request: one entity for database, input and output.
- Copying in a loop: `for (k in body) user[k] = body[k]`, `setattr(user, k, v)`, `BeanUtils.copyProperties(input, entity)`.
- A list of forbidden fields instead of the allowed ones (`exclude`, `$guarded`, `omit`): the next field is allowed by default.
- A list of the allowed that contains too much: `permit(:name, :email, :role)` in the action of an ordinary user.
- Two readings of the same request: the check looks at the parsed object, the save uses the original body.

## The safe way
kind: safe
when: dto, schema, pick, allowlist, fillable, permit, expect, serializer, input, response, whitelist, select
- A type for each operation, with only the fields that this person may write in this action: `CreateOrder`, `UpdateProfile`, `AdminUpdateUser`. Not one type for all.
- Copy by name from that type to the entity. The lines are few, and a review sees them.
- What the server decides is set by the server after the copy: owner and customer from the session, price from the catalogue, state from the logic.
- Unknown fields: refuse them (400), so that a client written wrongly is noticed as well.
- Changing role, state, owner or amount is an action of its own, with its own permission and its own trace.
- Answers have a type too: list the fields that go out.

### for: javascript, typescript
```ts
const UpdateProfile = z.strictObject({ name: z.string().max(80), bio: z.string().max(500).optional() });
const { name, bio } = UpdateProfile.parse(req.body);
await prisma.user.update({ where: { id: session.userId }, data: { name, bio }, select: { id: true, name: true, bio: true } });
```
NestJS: `new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true })`; the DTO must be a class with decorators, an interface leaves no trace at run time. TypeORM: `save(req.body)` updates the row of the `id` that arrives. Sequelize: `update(values, { fields: [...] })`. Mongoose drops fields that are not in the schema, but `role` is in the schema.

### for: python
Django: `fields = ["name", "bio"]` in `ModelForm` and in the serializers, never `"__all__"` nor `exclude`; `read_only_fields` for what is only shown; owner in `serializer.save(owner=self.request.user)`. No `Model(**request.data)`. pydantic: separate models for input and output, `ConfigDict(extra="forbid")`, and `model_dump(exclude_unset=True)` for a partial update. FastAPI: `response_model`. SQLModel: a class with `table=True` does not validate, do not use it as input.

### for: java, kotlin, scala, groovy
```java
record UpdateProfile(@NotBlank @Size(max = 80) String name, @Size(max = 500) String bio) {}
```
No `@Entity` in `@RequestBody` or `@ModelAttribute`. For forms that already bind an object: `@InitBinder` with `setAllowedFields`. Spring Boot switches off the error for unknown properties of Jackson: `spring.jackson.deserialization.fail-on-unknown-properties=true` to have it. MapStruct: `unmappedTargetPolicy = ReportingPolicy.ERROR` shows new fields while compiling.

### for: csharp, fsharp, vbnet
```csharp
public record UpdateProfile(string Name, string? Bio);
```
`[Bind(nameof(User.Name))]` counts for forms only, not for a JSON body. `TryUpdateModelAsync(user, "", u => u.Name, u => u.Bio)` with the list. To refuse unknown fields: `[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]` (.NET 8+).

### for: go
```go
var in struct { Name string `json:"name"`; Bio string `json:"bio"` }
dec := json.NewDecoder(r.Body); dec.DisallowUnknownFields()
if err := dec.Decode(&in); err != nil { http.Error(w, "bad request", http.StatusBadRequest); return }
```
Do not decode into the struct of the database: every exported field can be written, also without a tag, and `encoding/json` version 1 ignores capital letters (`ISADMIN`). `json:"-"` closes one field and is easily forgotten. GORM: `Select("Name", "Bio").Updates(…)`.

### for: php
```php
$data = $request->validate(['name' => ['required', 'string', 'max:80'], 'bio' => ['nullable', 'string', 'max:500']]);
$request->user()->update($data);
```
Laravel: `$request->validated()`, never `all()`; `$fillable` with the harmless fields only; `$guarded = []` and `Model::unguard()` open everything, `forceFill` skips the list. Symfony: a DTO with `#[MapRequestPayload]`, and in forms `allow_extra_fields` left at false.

### for: ruby
```ruby
current_user.update!(params.expect(user: [:name, :bio]))   # Rails 8+; before: params.require(:user).permit(:name, :bio)
```
`permit!`, `to_unsafe_h` and a hash made by hand switch the protection off. With `accepts_nested_attributes_for` the permitted `id` and `_destroy` reach the children: check that they belong to the parent.

### for: rust, swift, dart
A struct for the request with `#[serde(deny_unknown_fields)]`, and a conversion written by hand to the row. In Swift and Dart the same: the type decoded from the network is not the one saved.

### for: graphql
The `input` type is the list: one for each mutation, without `role` or `ownerId`. Generators that expose the whole table (Hasura, PostGraphile, crud of an ORM) need permissions for each column.

## How to prove it
kind: check
when: test, security, update, create, role, dto
- For each entrance that writes: a valid request with `role`, `isAdmin`, `ownerId`, `tenantId`, `id`, `createdAt` and one invented field added. Then read the row in the database, not the answer: nothing of that has changed, or the answer is 400.
- The same names in another form: `is_admin`, `IsAdmin`, nested, in the query string, in a form instead of JSON.
- A test that compares the fields accepted with a list written in the test: it fails when somebody adds one, and makes them think.
- For answers: a test on the exact list of keys of the JSON, for an ordinary person and for an administrator.
- Repair by creating the type for the request. If the project has none, start from the entrances that touch people, money and permissions.

## What looks like it and is not
kind: not
- A whole object passed on after a schema that is strict or that drops unknown fields, when the schema contains only fields that this person may write.
- Internal tools and imports run by who already manages the database.
- `Object.assign` on local options, `**kwargs` between functions of the program.
- Fields that can be written but are then recalculated by the server: check that they really are, always.
