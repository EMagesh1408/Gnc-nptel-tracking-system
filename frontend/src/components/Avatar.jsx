import React from "react";
import { initialsOf } from "../utils/person";

// A person's picture, or their initials on a gold tile when they have not added one.
// Pass the size, shape and text size through className (e.g. "w-9 h-9 rounded-full text-[13px]").
export default function Avatar({ user, className = "", title }) {
  return (
    <span className={`who-avatar inline-flex items-center justify-center font-bold overflow-hidden shrink-0 ${className}`} title={title} aria-hidden="true">
      {user?.avatar ? <img src={user.avatar} alt="" className="w-full h-full object-cover" draggable={false} /> : initialsOf(user)}
    </span>
  );
}
