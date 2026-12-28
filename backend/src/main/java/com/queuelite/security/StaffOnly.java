package com.queuelite.security;

import java.lang.annotation.ElementType;
import java.lang.annotation.Retention;
import java.lang.annotation.RetentionPolicy;
import java.lang.annotation.Target;

/** The route exposes or changes patient data: a signed-in staff session is required. */
@Target(ElementType.METHOD)
@Retention(RetentionPolicy.RUNTIME)
public @interface StaffOnly {
    /** Privileged operations on installations using individual staff identities. */
    boolean manager() default false;
    /** Endpoints without a shared-passcode equivalent. */
    boolean named() default false;
}
