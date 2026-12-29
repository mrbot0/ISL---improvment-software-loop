---
title: Objective-C
about: Objective-C kept healthy beside Swift: ownership and cycles, messages to nil, NSError done right, annotations for the bridge.
language: objc
checked: 2026-12
versions: the language is stable and moves with clang and Xcode (27 in September 2026). What matters is the deployment target, whether ARC is on (CLANG_ENABLE_OBJC_ARC), and what the bridging header exposes.
---
New screens are written in Swift; Objective-C is maintained. On a value of type `id` the compiler accepts any method that some class has, `nil` swallows
messages without a word, and memory is counted: faults show as things that do not happen, or as crashes far from their cause.

## Declarations that say the truth
kind: idiom
when: @interface, @property, NS_ASSUME_NONNULL_BEGIN, nullable, instancetype, NS_ENUM, NS_DESIGNATED_INITIALIZER, @protocol, @class, NSArray<, copy, strong
- Headers between `NS_ASSUME_NONNULL_BEGIN` and `NS_ASSUME_NONNULL_END`, with `nullable` where it is true. Without them Swift sees `String!` and crashes there.
- `@property (nonatomic, copy) NSString *name;`: `copy` for `NSString`, `NSArray`, `NSDictionary` and blocks, otherwise a caller that passed a mutable one can change it later. `strong` for the others, `weak` for delegates and outlets.
- Types inside collections: `NSArray<Order *> *orders`. `instancetype` in initialisers. `NS_ENUM` and `NS_OPTIONS`, not a bare `enum`.
- Setters through `self.name`, except in `init` and `dealloc`, where one uses `_name`.
- In the header only what others need; the rest in a class extension in the `.m`. `@class X;` in place of an `#import` in headers.
- Methods added by a category to a class of others carry a prefix, `abc_trimmed`: two with the same name replace each other at random.

## Errors
kind: errors
when: NSError, error:, @try, @catch, @throw, NSException, NSAssert, NSParameterAssert, NSInvalidArgumentException, completionHandler
- Look at the returned value and then at the error: `if (![data writeToURL:url options:0 error:&error]) { … }`. `error` can hold something also when all went well.
- In a method of yours that can fail: `if (error) *error = [NSError errorWithDomain:… code:… userInfo:…]`, because the caller can pass `NULL`, and return `NO` or `nil`. Then Swift sees it as `throws`.
- `@try` is for mistakes of the program, not for ordinary errors: with ARC an exception that passes leaves memory behind.
- Exceptions that come from data: `nil` in `@[…]` or `@{…}`, an index out of range, `objectForKey` on an `NSNull` that came with JSON. Check the class: `[x isKindOfClass:NSString.class]`.
- A completion handler is called once on every way out, and it is written on which queue.

## Memory and blocks
kind: resources
when: __weak, __strong, __block, block, dealloc, retain, release, autorelease, @autoreleasepool, __bridge, __bridge_transfer, CFRelease, NSTimer, delegate, addObserver
- A block kept by an object and that uses `self`, or `_ivar`, which is `self` too, is a cycle: `__weak typeof(self) weakSelf = self;` outside, `__strong typeof(weakSelf) self = weakSelf; if (!self) return;` inside.
- `NSTimer` and `CADisplayLink` hold their target until `invalidate`: an `invalidate` written in `dealloc` is never reached. For timers, the version with a block and a weak `self`.
- Core Foundation: what comes from functions with `Create` or `Copy` in the name is yours. `CFRelease`, or `__bridge_transfer` to hand it to ARC. `CFRelease(NULL)` crashes.
- KVO: `removeObserver:forKeyPath:context:` before the observer goes away. Observers of `NSNotificationCenter` added with a block give a token: keep it and remove that.

## Threads
kind: concurrency
when: dispatch_async, dispatch_sync, dispatch_once, dispatch_get_main_queue, @synchronized, NSOperationQueue, performSelector, atomic, dispatch_semaphore_wait, NSLock
- `dispatch_sync` to the main queue from the main thread, or to the queue where one already is, stops for ever.
- The interface only on the main queue. The answers of `NSURLSession` arrive on another one.
- `atomic` protects the single reading of a property, not a list that two threads change. A serial queue that owns the state, or `os_unfair_lock`.
- `dispatch_semaphore_wait` on the main thread for a network call: the system closes an application that does not answer.

## Security in Objective-C
kind: security
when: NSLog, stringWithFormat, NSKeyedUnarchiver, NSUserDefaults, NSPredicate, predicateWithFormat, sqlite3_exec, strcpy, memcpy, system(, NSTask, didReceiveChallenge, arc4random
- `NSLog(text)` with a text from outside as format reads memory: `NSLog(@"%@", text)`. The same for `stringWithFormat:`; in `predicateWithFormat:` it changes the query. `-Wformat-security` as an error.
- `NSSecureCoding` and `unarchivedObjectOfClass:fromData:error:`, never `unarchiveObjectWithData:`.
- SQL with `sqlite3_bind_text`. Commands with `NSTask` and a list of arguments.
- Secrets in the Keychain, not in `NSUserDefaults`. In `didReceiveChallenge` do not accept every certificate.

## Where people go wrong
kind: pitfalls
- A message to `nil` gives 0, `NO` or `nil`: `[missing isEqualToString:x]` is `NO`, and `missing.count == 0` is true. Look for the property never set.
- `==` compares pointers: `isEqualToString:`, `isEqual:`. A class that overrides `isEqual:` overrides `hash` too.
- `if (number)` with an `NSNumber *` asks whether it is there, not whether it is true: `number.boolValue`.
- `NSNotFound` is not -1 and is not false: `range.location != NSNotFound`.
